"""Score profiles with gate/claude-env.ts before and after the consistency engine, without opening a browser.

Each profile becomes the ClaudeEnv signals a page would read (consistency.derive), on a host whose own timezone,
locale and fonts are Chinese, which is where an unaligned value leaks from. Real-browser scores stay with the
fingerprint-score workflow, this compares configurations.

    uv run python gate/consistency_claude.py --count 50 --egress US
exit 0 when no fixed or generated profile scores above its legacy original, 1 otherwise; with a CN egress an
aligned profile is meant to look Chinese, so the comparison only makes sense for other egress countries.
"""

from __future__ import annotations

import argparse
import json
import random
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from hx_browser import consistency, leakproof, locale  # noqa: E402
from hx_browser.consistency import derive, engine  # noqa: E402
from hx_browser.fingerprint import gen_random_fingerprint  # noqa: E402

HOST_TZ, HOST_LOCALE, HOST_CJK_FONT = "Asia/Shanghai", "zh-CN", "Noto Sans CJK SC"
SCORER = HERE / "claude-env.ts"


def signals(profile: dict, context: dict) -> dict:
    env, ctx = engine.load_profile(profile), engine.load_context(context)
    v = derive.view(env, ctx)
    tz = v["timezone"] or HOST_TZ
    langs = v["languages"] or [HOST_LOCALE]
    off = datetime.now(timezone.utc).astimezone(ZoneInfo(tz)).utcoffset()
    return {
        "timeZone": tz,
        "intlLocale": langs[0],
        "tzOffset": -int(off.total_seconds() // 60) if off is not None else 0,
        "languages": langs,
        "ua": v["user_agent"],
        "platform": v["platform"],
        "brands": [b["brand"] for b in v["brands"]],
        "cnFonts": [] if env.prefs.font_isolation == "strict" else [HOST_CJK_FONT],
        "vendorFonts": [],
        "webglRenderer": env.fingerprint.webgl_renderer,
        "webrtcIps": [] if leakproof.webrtc_guarded(env) else ["192.0.2.10"],
    }


def score(sig: dict) -> int:
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(sig, f)
    out = subprocess.run(["node", "--experimental-strip-types", str(SCORER), f.name], capture_output=True, text=True)
    line = next(x for x in out.stdout.splitlines() if x.startswith("RESULT "))
    return int(json.loads(line[len("RESULT ") :])["score"])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=30)
    ap.add_argument("--egress", default="US")
    ap.add_argument("--host-os", default="Linux")
    args = ap.parse_args()
    eg = {"country": args.egress, "timezone": locale.tz_for_country(args.egress)}
    ctx = {"egress": eg, "kernel": {"family": "blink", "major": 146}, "host_os": args.host_os}
    rows, worse = [], 0
    for seed in range(args.count):
        random.seed(seed)
        fp = gen_random_fingerprint("sun", None, None)
        fp.pop("_fp")
        legacy = {"fingerprint": fp}
        fixed = consistency.fix(legacy, ctx)["profile"]
        gen = consistency.generate({"seed": seed, "egress": eg, "host_os": args.host_os, "major": 146})["profile"]
        a, b, g = score(signals(legacy, ctx)), score(signals(fixed, ctx)), score(signals(gen, ctx))
        worse += b > a or g > a
        rows.append((seed, a, b, g))
    for r in rows:
        print("seed=%d legacy=%d fixed=%d generated=%d" % r)
    n = len(rows)
    print(
        "SUMMARY legacy_avg=%.1f fixed_avg=%.1f generated_avg=%.1f worse=%d/%d"
        % (sum(r[1] for r in rows) / n, sum(r[2] for r in rows) / n, sum(r[3] for r in rows) / n, worse, n)
    )
    return 1 if worse else 0


if __name__ == "__main__":
    sys.exit(main())
