"""Region, leak and prefs checks: fonts, timezone and language against the P layer egress, WebRTC, pref conflicts.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from .. import leakproof, locale
from ..profile_rules import is_firefox, validate_prefs
from .issue import ERROR, INFO, WARN, _issue


def _fonts(r, env, ctx, v):
    """Chinese fonts are kept only for a Chinese profile, judged by the egress country when there is one."""
    mode = env.prefs.font_isolation
    country = ctx.egress.country if ctx.egress else ""
    lang = (locale.lang_for_country(country) or ",".join(v["languages"]) or "en-US").split(",")[0]
    want = "baseline" if lang.split("-")[0].lower() == "zh" else "strict"
    if mode in ("inherit", ""):
        return [_issue(r, "prefs.font_isolation", mode, want, "字体未隔离, 网页能枚举宿主全部字体 (含中文字体)")]
    if mode == "baseline" and want == "strict":
        return [_issue(r, "prefs.font_isolation", mode, want, "baseline 保留宿主中文字体, 与非中文画像 %s 不符" % lang)]
    return []


def _tz_offset(name: str, at: datetime) -> int | None:
    try:
        off = at.astimezone(ZoneInfo(name)).utcoffset()
        return int(off.total_seconds()) if off is not None else None
    except Exception:  # noqa: BLE001
        return None


def _tz_patch(env, tz: str) -> dict:
    mode = env.prefs.timezone_mode
    if mode == "custom":
        return {"prefs.timezone": tz}
    if mode == "system":
        return {"prefs.timezone_mode": "inherit", "fingerprint.timezone": tz}
    return {"fingerprint.timezone": tz}


def _timezone(r, env, ctx, v):
    tz = v["timezone"]
    if is_firefox(env) and env.prefs.firefox_resist_fingerprinting:
        return []
    eg = ctx.egress
    want = (eg.timezone or locale.tz_for_country(eg.country)) if eg else locale.tz_for_country(env.country)
    if not want:
        if not tz:
            return [_issue(r, "fingerprint.timezone", "", None, "没有出口信息, 时区跟随宿主", severity=INFO)]
        return []
    if env.prefs.timezone_mode == "ip" and eg:
        return []
    sev = ERROR if eg else WARN
    src = "出口 %s %s" % (eg.country, want) if eg else "国家 %s %s" % (env.country, want)
    if not tz:
        return [
            _issue(r, "fingerprint.timezone", "", want, "时区跟随宿主, 与%s 不一致" % src, sev, _tz_patch(env, want))
        ]
    if tz == want:
        return []
    at = datetime.now(timezone.utc)
    same = _tz_offset(tz, at) == _tz_offset(want, at)
    return [
        _issue(
            r,
            "fingerprint.timezone",
            tz,
            want,
            "时区与%s 不一致: %s" % (src, tz),
            WARN if same else sev,
            _tz_patch(env, want),
        )
    ]


def _lang_patch(env, langs: str) -> dict:
    if env.prefs.language_mode == "custom":
        return {"prefs.languages": langs.split(",")}
    return {"fingerprint.language": langs}


def _language(r, env, ctx, v):
    eg = ctx.egress
    country = eg.country if eg else env.country
    want = locale.lang_for_country(country)
    if not want or not v["languages"] or (env.prefs.language_mode == "ip" and eg):
        return []
    bases = {x.split("-")[0].lower() for x in want.split(",")}
    first = v["languages"][0].split("-")[0].lower()
    if first in bases:
        return []
    sev = (WARN if first == "en" else ERROR) if eg else WARN
    return [
        _issue(
            r,
            "fingerprint.language",
            ",".join(v["languages"]),
            want,
            "首选语言 %s 与%s %s 不符" % (v["languages"][0], "出口" if eg else "国家", country),
            sev,
            _lang_patch(env, want),
        )
    ]


def _lang_format(r, env, ctx, v):
    langs = v["languages"]
    if len(langs) == 1 and "-" in langs[0]:
        fixed = "%s,%s" % (langs[0], langs[0].split("-")[0])
        return [
            _issue(
                r,
                "fingerprint.language",
                langs[0],
                fixed,
                "真浏览器的语言列表会带基础语言, 例如 en-US,en",
                patch=_lang_patch(env, fixed),
            )
        ]
    return []


def _country(r, env, ctx, v):
    eg = ctx.egress
    if eg and eg.country and env.country and env.country.upper() != eg.country.upper():
        return [
            _issue(r, "country", env.country, eg.country, "环境标的国家 %s 与出口 %s 不同" % (env.country, eg.country))
        ]
    return []


def _webrtc(r, env, ctx, v):
    if leakproof.webrtc_guarded(env) or leakproof.WEBRTC_REAL in (env.leak_ack or []):
        return []
    return [
        _issue(
            r,
            "fingerprint.webrtc_mode",
            env.fingerprint.webrtc_mode,
            "proxy",
            leakproof.TEXT[leakproof.WEBRTC_REAL],
            patch={"fingerprint.webrtc_mode": "proxy", "prefs.webrtc": "inherit"},
        )
    ]


def _webrtc_ip(r, env, ctx, v):
    ip = env.fingerprint.webrtc_public_ip
    if ip and ctx.egress and ctx.egress.ip and ip != ctx.egress.ip:
        return [_issue(r, "fingerprint.webrtc_public_ip", ip, ctx.egress.ip, "WebRTC 公网 IP 与出口 IP 不同")]
    return []


def _prefs(r, env, ctx, v):
    return [_issue(r, "prefs", None, None, m) for m in validate_prefs(env)]
