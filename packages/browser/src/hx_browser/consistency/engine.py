"""check, fix and generate, pure functions over the profile shape in docs/reference/consistency-api.md.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

import random

from .. import locale
from ..fingerprint import parse_resolution
from ..models import Environment
from . import derive, devices, rules
from .derive import Context, Egress
from .devices import BLINK, GECKO, WEBKIT, Device

PROFILE_KEYS = ("fingerprint", "prefs", "country", "leak_ack")
BROWSER_OF = {BLINK: "sun", GECKO: "flower", WEBKIT: "safari"}  # browser-gate: allow-legacy model field values
MAX_ROUNDS = 3


def load_profile(data: dict | None) -> Environment:
    """Profile dict (or a whole environment record) to the model, unknown keys dropped."""
    data = data or {}
    return Environment.model_validate({k: data[k] for k in PROFILE_KEYS if k in data})


def dump_profile(env: Environment) -> dict:
    return {
        "fingerprint": env.fingerprint.model_dump(),
        "prefs": env.prefs.model_dump(),
        "country": env.country,
        "leak_ack": list(env.leak_ack or []),
    }


def load_context(data: dict | None) -> Context:
    data = data or {}
    eg = data.get("egress") or None
    kernel = data.get("kernel") or {}
    egress = None
    if isinstance(eg, dict) and (eg.get("country") or eg.get("timezone") or eg.get("ip")):
        egress = Egress(str(eg.get("ip") or ""), str(eg.get("country") or "").upper(), str(eg.get("timezone") or ""))
    return Context(
        egress=egress,
        family=str(kernel.get("family") or ""),
        major=int(kernel.get("major") or 0),
        host_os=str(data.get("host_os") or ""),
        egress_source=str(data.get("egress_source") or ("context" if egress else "none")),
    )


def _matches(env: Environment, d: Device, ctx: Context) -> bool:
    fp = env.fingerprint
    fam = derive.family_of(env, ctx)
    return (
        d.os == fp.os
        and fam in d.families
        and fp.resolution == d.resolution
        and derive.dpr(env) == d.dpr
        and fp.hardware_concurrency == d.cores
        and fp.webgl_renderer in ("", d.webgl_renderer)
        and fp.device_memory == derive.reported_memory(d.memory_gb, fam, ctx.major)
    )


def device_of(env: Environment, ctx: Context) -> str:
    """Preset whose hardware fields all match, empty when none does."""
    return next((d.id for d in devices.DEVICES if _matches(env, d, ctx)), "")


def check(profile: dict, context: dict | None = None) -> dict:
    env, ctx = load_profile(profile), load_context(context)
    issues = rules.run(env, ctx)
    counts = {s: sum(1 for i in issues if i.severity == s) for s in (rules.ERROR, rules.WARN, rules.INFO)}
    return {
        "ok": counts[rules.ERROR] == 0,
        "counts": counts,
        "issues": [i.public() for i in issues],
        "derived": derive.view(env, ctx),
        "device": device_of(env, ctx),
        "egress_source": ctx.egress_source,
    }


def _vendor_token(renderer: str) -> str:
    return renderer[7:].split(",")[0] if renderer.startswith("ANGLE (") else ""


def nearest_device(env: Environment, ctx: Context) -> Device | None:
    """Preset closest to the current hardware fields, on the profile's own os and kernel family."""
    fp = env.fingerprint
    fam = derive.family_of(env, ctx)
    pool = devices.matching(fp.os, fam) or devices.matching(ctx.host_os or devices.LINUX, fam)
    size = parse_resolution(fp.resolution)

    def score(d: Device) -> int:
        return (
            3 * (fp.webgl_renderer == d.webgl_renderer)
            + 2 * (_vendor_token(fp.webgl_renderer) == _vendor_token(d.webgl_renderer) != "")
            + 2 * (size == (d.width, d.height))
            + (fp.hardware_concurrency == d.cores)
            + (
                derive.reported_memory(fp.device_memory, fam, ctx.major)
                == derive.reported_memory(d.memory_gb, fam, ctx.major)
            )
        )

    return max(pool, key=score) if pool else None


def apply_device(env: Environment, d: Device, ctx: Context) -> dict:
    """Write one preset into the hardware fields, return field to (old, new) for the fields that changed."""
    fp = env.fingerprint
    fam = derive.family_of(env, ctx)
    want = {
        "os": d.os,
        "device_type": "desktop",
        "resolution": d.resolution,
        "device_scale_factor": d.dpr,
        "color_depth": d.color_depth,
        "hardware_concurrency": d.cores,
        "device_memory": derive.reported_memory(d.memory_gb, fam, ctx.major),
        "webgl_vendor": d.webgl_vendor if fam != GECKO else "",
        "webgl_renderer": d.webgl_renderer if fam != GECKO else "",
    }
    changed = {}
    for key, val in want.items():
        if getattr(fp, key) != val:
            changed["fingerprint." + key] = (getattr(fp, key), val)
            setattr(fp, key, val)
    return changed


def _get(env: Environment, path: str):
    obj = env
    for part in path.split("."):
        obj = getattr(obj, part)
    return obj


def _set(env: Environment, path: str, value) -> None:
    *head, last = path.split(".")
    obj = env
    for part in head:
        obj = getattr(obj, part)
    setattr(obj, last, value)


def fix(profile: dict, context: dict | None = None) -> dict:
    env, ctx = load_profile(profile), load_context(context)
    applied: list[dict] = []
    for _ in range(MAX_ROUNDS):
        issues = [i for i in rules.run(env, ctx) if i.patch or i.rule in rules.HARDWARE_RULES]
        loose = not device_of(env, ctx)
        if not issues and not loose:
            break
        if loose or (any(i.rule in rules.HARDWARE_RULES and i.severity != rules.INFO for i in issues)):
            d = nearest_device(env, ctx)
            if d is not None:
                for path, (old, new) in apply_device(env, d, ctx).items():
                    applied.append({"rule": "device", "field": path, "from": old, "to": new, "device": d.id})
        for issue in issues:
            for path, value in issue.patch.items():
                old = _get(env, path)
                if old != value:
                    _set(env, path, value)
                    applied.append({"rule": issue.rule, "field": path, "from": old, "to": value})
    out = check(dump_profile(env), context)
    return {
        "profile": dump_profile(env),
        "applied": applied,
        "device": out["device"],
        "remaining": out["issues"],
        "egress_source": ctx.egress_source,
    }


def _region(env: Environment, egress: Egress | None, country: str) -> None:
    eg = egress or (Egress(country=country.upper()) if country else None)
    tz = (eg.timezone or locale.tz_for_country(eg.country)) if eg else ""
    if not tz:
        env.prefs.timezone_mode = "ip"
        env.prefs.language_mode = "ip"
        env.fingerprint.language = "en-US,en"
        return
    env.country = eg.country
    env.fingerprint.timezone = tz
    env.fingerprint.language = locale.lang_for_country(eg.country) or "en-US,en"


def generate(constraints: dict | None = None) -> dict:
    c = constraints or {}
    rng = random.Random(c["seed"]) if c.get("seed") is not None else random.Random()
    ctx = load_context(
        {
            "egress": c.get("egress"),
            "kernel": {"family": c.get("family"), "major": c.get("major")},
            "host_os": c.get("host_os"),
        }
    )
    fam = ctx.family or BLINK
    ctx.family = fam
    picked = devices.by_id(c.get("device", ""))
    os_name = picked.os if picked else (devices.MACOS if fam == WEBKIT else c.get("os") or ctx.host_os or devices.LINUX)
    pool = [picked] if picked else devices.matching(os_name, fam)
    if not pool or fam not in pool[0].families:
        raise ValueError("没有 %s / %s 的预置机型" % (os_name, fam))
    d = rng.choice(pool)
    env = Environment()
    fp = env.fingerprint
    fp.browser, fp.kernel = BROWSER_OF[fam], str(c.get("kernel") or "")
    fp.user_agent, fp.canvas_noise, fp.audio_noise, fp.webgl_noise = "", True, True, True
    fp.webrtc_mode = "proxy"
    apply_device(env, d, ctx)
    _region(env, ctx.egress, str(c.get("country") or ""))
    first = fp.language.split(",")[0].split("-")[0].lower()
    env.prefs.font_isolation = "baseline" if first == "zh" else "strict"
    profile = dump_profile(env)
    return {"profile": profile, "device": d.id, "issues": check(profile, _ctx_dict(ctx))["issues"]}


def _ctx_dict(ctx: Context) -> dict:
    eg = ctx.egress
    return {
        "egress": {"ip": eg.ip, "country": eg.country, "timezone": eg.timezone} if eg else None,
        "kernel": {"family": ctx.family, "major": ctx.major},
        "host_os": ctx.host_os,
    }


def rules_table() -> list[dict]:
    return [r.public() for r in rules.RULES]


def devices_table(os_name: str = "", family: str = "") -> list[dict]:
    return [d.public() for d in devices.matching(os_name, family)]
