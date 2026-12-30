"""What a page reads from a profile, the same derivation the injection script and launch path use.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .. import kernels, mac_models
from ..fingerprint import UA_PLATFORMS, parse_resolution, platform_for, ua_for
from ..profile_rules import effective_languages, effective_timezone
from .devices import BLINK, GECKO, WEBKIT

# Chrome 147 moved desktop deviceMemory to 2..32, chromestatus.com/feature/6330376953921536
MEMORY_GRID_SINCE = 147
MEMORY_GRID_NEW = (2, 4, 8, 16, 32)
MEMORY_GRID_OLD = (0.25, 0.5, 1, 2, 4, 8)
_UA_OS = (
    ("Windows NT", "Windows"),
    ("Macintosh", "macOS"),
    ("Mac OS X", "macOS"),
    ("X11; Linux", "Linux"),
    ("Linux x86_64", "Linux"),
    ("Android", "Android"),
    ("iPhone", "iOS"),
)
_UA_MAJOR = re.compile(r"(?:Chrome|Chromium|Firefox)/(\d+)")


@dataclass
class Egress:
    ip: str = ""
    country: str = ""
    timezone: str = ""


@dataclass
class Context:
    egress: Egress | None = None
    family: str = ""
    major: int = 0
    host_os: str = ""
    egress_source: str = "none"
    notes: list[str] = field(default_factory=list)


def family_of(env, ctx: Context) -> str:
    return ctx.family or kernels.family_of(env)


def ua_os(ua: str) -> str:
    """os named by a User-Agent platform token, empty when the UA names none."""
    for token, name in _UA_OS:
        if token in ua:
            return name
    return ""


def ua_major(ua: str) -> int:
    m = _UA_MAJOR.search(ua or "")
    return int(m.group(1)) if m else 0


def memory_grid(family: str, major: int) -> tuple:
    """deviceMemory values a kernel can report, empty for kernels without the API."""
    if family != BLINK:
        return ()
    if not major:
        return tuple(sorted(set(MEMORY_GRID_OLD) | set(MEMORY_GRID_NEW)))
    return MEMORY_GRID_NEW if major >= MEMORY_GRID_SINCE else MEMORY_GRID_OLD


def reported_memory(physical: float, family: str, major: int) -> float:
    """Physical GB rounded to the nearest grid value (ties go down, as the spec does), 0 without deviceMemory."""
    if family != BLINK or physical <= 0:
        return 0
    grid = MEMORY_GRID_OLD if major and major < MEMORY_GRID_SINCE else MEMORY_GRID_NEW
    return min(grid, key=lambda g: (abs(g - physical), g))


def client_hints(os_name: str, ua: str) -> dict:
    """navigator.userAgentData fields for a Chromium UA on os_name, empty brands when the UA is not Chromium."""
    cfg = UA_PLATFORMS.get(os_name, UA_PLATFORMS["Linux"])
    major = ua_major(ua) if "Chrome/" in (ua or "") else 0
    brands = []
    if major:
        brands = [
            {"brand": "Chromium", "version": str(major)},
            {"brand": "Google Chrome", "version": str(major)},
            {"brand": "Not-A.Brand", "version": "99"},
        ]
    return {
        "hint_platform": cfg["hint_platform"],
        "hint_platform_version": cfg["hint_platform_version"],
        "hint_architecture": cfg["hint_architecture"],
        "client_hints_brands": brands,
        "ua_full_version": "%d.0.0.0" % major if major else "",
    }


def user_agent(env, ctx: Context) -> str:
    """Configured UA, else what guard.effective_user_agent builds from the kernel, empty when the major is unknown."""
    fp = env.fingerprint
    if fp.user_agent:
        return fp.user_agent
    if family_of(env, ctx) == WEBKIT:
        return mac_models.safari_user_agent()
    if family_of(env, ctx) == GECKO:
        return ""
    return ua_for(fp.os, str(ctx.major)) if ctx.major else ""


def default_dpr(os_name: str, width: int) -> float:
    from ..guard import default_dpr as guard_dpr  # guard imports this package lazily, keep the cycle open

    return guard_dpr(os_name, width)


def dpr(env) -> float:
    fp = env.fingerprint
    width = (parse_resolution(fp.resolution) or (1280, 820))[0]
    return float(fp.device_scale_factor or default_dpr(fp.os, width))


def egress_languages(ctx: Context) -> str:
    from .. import locale

    return locale.lang_for_country(ctx.egress.country) if ctx.egress else ""


def view(env, ctx: Context) -> dict:
    """Values the page reads, keyed as the contract documents them."""
    fp = env.fingerprint
    fam = family_of(env, ctx)
    ua = user_agent(env, ctx)
    # the injection never overrides userAgentData, so Client Hints come from the real kernel on the host
    hints = client_hints(ctx.host_os or fp.os, ua) if fam == BLINK else {"client_hints_brands": [], "hint_platform": ""}
    eg_tz = ctx.egress.timezone if ctx.egress else ""
    langs = effective_languages(env, egress_languages(ctx))
    return {
        "family": fam,
        "user_agent": ua,
        "platform": platform_for(fp.os),
        "hint_platform": hints["hint_platform"],
        "brands": hints["client_hints_brands"],
        "device_memory": reported_memory(fp.device_memory, fam, ctx.major),
        "screen": fp.resolution,
        "dpr": dpr(env),
        "timezone": effective_timezone(env, eg_tz),
        "languages": [x.strip() for x in langs.split(",") if x.strip()],
    }
