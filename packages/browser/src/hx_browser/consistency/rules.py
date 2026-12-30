"""Consistency rules, one registry row per fact; criteria that already live elsewhere are called, not copied.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Callable
from zoneinfo import ZoneInfo

from .. import leakproof, locale, tlsprobe
from ..fingerprint import parse_resolution
from ..profile_rules import is_firefox, validate_prefs
from . import derive
from .devices import BLINK, MACOS, OSES, WEBKIT, WINDOWS, panels

ERROR, WARN, INFO = "error", "warn", "info"
GROUPS = ("ua", "gpu", "hardware", "host", "region", "leak", "prefs")
DPR_BY_OS = {WINDOWS: (1.0, 1.25, 1.5, 1.75, 2.0), MACOS: (1.0, 2.0), "Linux": (1.0, 1.25, 1.5, 2.0)}
DEPTH_BY_OS = {MACOS: (24, 30)}
CORES_GRID = (2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24, 28, 32)
GPU_BACKEND = {WINDOWS: ("D3D11", "Direct3D"), MACOS: ("Metal", "OpenGL 4.1"), "Linux": ("OpenGL", "Vulkan")}
MAC_GPU_VENDORS = ("Apple", "AMD", "Intel")


@dataclass
class Issue:
    rule: str
    severity: str
    field: str
    actual: object
    suggest: object = None
    patch: dict = field(default_factory=dict)
    message: str = ""

    def public(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class Rule:
    id: str
    group: str
    severity: str
    fields: tuple[str, ...]
    title: str
    fn: Callable

    def public(self) -> dict:
        return {
            "id": self.id,
            "group": self.group,
            "severity": self.severity,
            "fields": list(self.fields),
            "title": self.title,
        }


def _issue(rule: Rule, field_: str, actual, suggest=None, message: str = "", severity: str = "", patch=None) -> Issue:
    p = patch if patch is not None else ({field_: suggest} if suggest is not None else {})
    return Issue(rule.id, severity or rule.severity, field_, actual, suggest, p, message or rule.title)


def _ua_kernel(r, env, ctx, v):
    ua = env.fingerprint.user_agent
    if v["family"] == WEBKIT:
        out = ["Safari 内核只会报 Safari UA"] if ua and ("Chrome/" in ua or "Version/" not in ua) else []
    else:
        out = tlsprobe.ua_conflicts(ua, v["family"], ctx.major)
    return [_issue(r, "fingerprint.user_agent", ua, "", m + ", 清空 UA 即按内核真实版本生成") for m in out]


def _ua_os(r, env, ctx, v):
    claimed = derive.ua_os(v["user_agent"])
    os_ = env.fingerprint.os
    if claimed and claimed != os_:
        return [
            _issue(
                r,
                "fingerprint.user_agent",
                v["user_agent"],
                "",
                "UA 写的是 %s, os 是 %s, navigator.platform 与 Client Hints 会按 os 报" % (claimed, os_),
            )
        ]
    return []


def _os_known(r, env, ctx, v):
    fp = env.fingerprint
    out = []
    if fp.os not in OSES:
        out.append(_issue(r, "fingerprint.os", fp.os, ctx.host_os or "Linux", "os 只支持桌面 Windows, macOS, Linux"))
    if fp.device_type != "desktop":
        out.append(
            _issue(
                r,
                "fingerprint.device_type",
                fp.device_type,
                "desktop",
                "非桌面设备类型会报触控点, 但 UA 与屏幕仍是桌面",
            )
        )
    if v["family"] == WEBKIT and fp.os != MACOS:
        out.append(_issue(r, "fingerprint.os", fp.os, MACOS, "Safari 内核只有 macOS"))
    return out


def _gpu_backend(r, env, ctx, v):
    fp = env.fingerprint
    ren = fp.webgl_renderer
    if not ren or v["family"] != BLINK:
        return []
    want = GPU_BACKEND.get(fp.os, ())
    if want and not any(w in ren for w in want):
        return [
            _issue(
                r,
                "fingerprint.webgl_renderer",
                ren,
                None,
                "WebGL 后端与 os 不符: %s 上的 Chrome 走 %s" % (fp.os, " / ".join(want)),
            )
        ]
    if fp.os == MACOS and not any(("ANGLE (%s," % x) in ren for x in MAC_GPU_VENDORS):
        return [_issue(r, "fingerprint.webgl_renderer", ren, None, "现役 Mac 不配这块显卡")]
    return []


def _gpu_vendor(r, env, ctx, v):
    fp = env.fingerprint
    if v["family"] == WEBKIT:
        bad = (fp.webgl_vendor and fp.webgl_vendor != "Apple Inc.") or (
            fp.webgl_renderer and fp.webgl_renderer != "Apple GPU"
        )
        return (
            [
                _issue(
                    r,
                    "fingerprint.webgl_renderer",
                    fp.webgl_renderer,
                    "Apple GPU",
                    "Safari 固定报 Apple Inc. / Apple GPU",
                    patch={"fingerprint.webgl_vendor": "Apple Inc.", "fingerprint.webgl_renderer": "Apple GPU"},
                )
            ]
            if bad
            else []
        )
    if fp.webgl_renderer and not fp.webgl_vendor:
        return [_issue(r, "fingerprint.webgl_vendor", "", None, "只写了 renderer 没写 vendor")]
    if fp.webgl_vendor.startswith("Google Inc. (") and fp.webgl_renderer.startswith("ANGLE ("):
        vend = fp.webgl_vendor[len("Google Inc. (") : -1]
        if not fp.webgl_renderer.startswith("ANGLE (%s," % vend):
            return [
                _issue(
                    r,
                    "fingerprint.webgl_vendor",
                    fp.webgl_vendor,
                    "Google Inc. (%s)" % fp.webgl_renderer[7:].split(",")[0],
                    "vendor 与 renderer 的厂商不同",
                )
            ]
    return []


def _screen(r, env, ctx, v):
    fp = env.fingerprint
    size = parse_resolution(fp.resolution)
    if not size:
        return [_issue(r, "fingerprint.resolution", fp.resolution, None, "分辨率格式应为 宽x高")]
    w, h = size
    phys = (round(w * v["dpr"]), round(h * v["dpr"]))
    if w < h:
        return [_issue(r, "fingerprint.resolution", fp.resolution, None, "桌面屏幕应为横屏")]
    if not any(abs(phys[0] - p[0]) <= 2 and abs(phys[1] - p[1]) <= 2 for p in panels()):
        return [
            _issue(
                r,
                "fingerprint.resolution",
                fp.resolution,
                None,
                "%s 乘 DPR %g 得到 %dx%d, 不是常见真实面板" % (fp.resolution, v["dpr"], phys[0], phys[1]),
            )
        ]
    return []


def _dpr(r, env, ctx, v):
    allowed = DPR_BY_OS.get(env.fingerprint.os, ())
    if allowed and v["dpr"] not in allowed:
        return [
            _issue(
                r,
                "fingerprint.device_scale_factor",
                v["dpr"],
                None,
                "%s 上没有 DPR %g" % (env.fingerprint.os, v["dpr"]),
            )
        ]
    return []


def _depth(r, env, ctx, v):
    d = env.fingerprint.color_depth
    allowed = DEPTH_BY_OS.get(env.fingerprint.os, (24,))
    return (
        []
        if d in allowed
        else [_issue(r, "fingerprint.color_depth", d, 24, "%s 上色深应为 %s" % (env.fingerprint.os, allowed))]
    )


def _cores(r, env, ctx, v):
    c = env.fingerprint.hardware_concurrency
    if not c:
        return []
    if v["family"] == WEBKIT and c not in (4, 8):
        return [_issue(r, "fingerprint.hardware_concurrency", c, 8 if c >= 8 else 4, "Safari 只报 4 或 8")]
    if c not in CORES_GRID:
        return [_issue(r, "fingerprint.hardware_concurrency", c, None, "核数 %d 不是常见 CPU 线程数" % c)]
    return []


def _memory(r, env, ctx, v):
    m = env.fingerprint.device_memory
    if not m:
        return []
    grid = derive.memory_grid(v["family"], ctx.major)
    if not grid:
        return [
            _issue(r, "fingerprint.device_memory", m, 0, "该内核没有 navigator.deviceMemory, 此值不生效", severity=INFO)
        ]
    if m not in grid:
        got = derive.reported_memory(m, v["family"], ctx.major)
        return [
            _issue(
                r,
                "fingerprint.device_memory",
                m,
                got,
                "内核 %s 的 deviceMemory 只会是 %s" % (ctx.major or "?", "/".join("%g" % g for g in grid)),
            )
        ]
    return []


def _tier(r, env, ctx, v):
    c, m = env.fingerprint.hardware_concurrency, v["device_memory"]
    if c and m and ((c >= 16 and m <= 4) or (c <= 4 and m >= 32)):
        return [_issue(r, "fingerprint.hardware_concurrency", c, None, "%d 线程配 %gGB 内存, 真机少见" % (c, m))]
    return []


def _host(r, env, ctx, v):
    os_ = env.fingerprint.os
    if not ctx.host_os or os_ == ctx.host_os or v["family"] == WEBKIT:
        return []
    sev = ERROR if v["family"] == BLINK else WARN
    return [
        _issue(
            r,
            "fingerprint.os",
            os_,
            ctx.host_os,
            "宿主是 %s, Client Hints (Sec-CH-UA-Platform), 字体与真实渲染仍是宿主的, 画像应与宿主同源" % ctx.host_os,
            sev,
        )
    ]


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


RULES: tuple[Rule, ...] = (
    Rule("ua.kernel", "ua", ERROR, ("fingerprint.user_agent",), "UA 与内核族或真实主版本矛盾", _ua_kernel),
    Rule("ua.os", "ua", ERROR, ("fingerprint.user_agent", "fingerprint.os"), "UA 平台与 os 矛盾", _ua_os),
    Rule("os.supported", "ua", ERROR, ("fingerprint.os", "fingerprint.device_type"), "os 与设备类型可用", _os_known),
    Rule(
        "gpu.backend",
        "gpu",
        ERROR,
        ("fingerprint.webgl_renderer", "fingerprint.os"),
        "WebGL 后端与 os 一致",
        _gpu_backend,
    ),
    Rule(
        "gpu.vendor",
        "gpu",
        ERROR,
        ("fingerprint.webgl_vendor", "fingerprint.webgl_renderer"),
        "WebGL vendor 与 renderer 一致",
        _gpu_vendor,
    ),
    Rule(
        "screen.panel",
        "hardware",
        WARN,
        ("fingerprint.resolution", "fingerprint.device_scale_factor"),
        "屏幕乘 DPR 是真实面板",
        _screen,
    ),
    Rule("screen.dpr", "hardware", WARN, ("fingerprint.device_scale_factor",), "DPR 是该 os 的缩放档", _dpr),
    Rule("screen.depth", "hardware", WARN, ("fingerprint.color_depth",), "色深与 os 一致", _depth),
    Rule("cpu.cores", "hardware", WARN, ("fingerprint.hardware_concurrency",), "核数是真实线程数", _cores),
    Rule("memory.grid", "hardware", ERROR, ("fingerprint.device_memory",), "deviceMemory 在内核的取值档上", _memory),
    Rule(
        "hardware.tier",
        "hardware",
        WARN,
        ("fingerprint.hardware_concurrency", "fingerprint.device_memory"),
        "核数与内存同档",
        _tier,
    ),
    Rule("host.os", "host", ERROR, ("fingerprint.os",), "画像 os 与宿主同源", _host),
    Rule("fonts.isolation", "host", WARN, ("prefs.font_isolation",), "字体按画像隔离", _fonts),
    Rule(
        "timezone.egress",
        "region",
        ERROR,
        ("fingerprint.timezone", "prefs.timezone_mode", "prefs.timezone"),
        "时区与出口一致",
        _timezone,
    ),
    Rule(
        "language.egress",
        "region",
        ERROR,
        ("fingerprint.language", "prefs.languages"),
        "首选语言与出口国家相符",
        _language,
    ),
    Rule("language.format", "region", INFO, ("fingerprint.language",), "语言列表带基础语言", _lang_format),
    Rule("country.egress", "region", WARN, ("country",), "环境国家与出口一致", _country),
    Rule("webrtc.guard", "leak", ERROR, ("fingerprint.webrtc_mode", "prefs.webrtc"), "WebRTC 不泄露真实 IP", _webrtc),
    Rule(
        "webrtc.public_ip", "leak", ERROR, ("fingerprint.webrtc_public_ip",), "WebRTC 公网 IP 等于出口 IP", _webrtc_ip
    ),
    Rule("prefs.valid", "prefs", ERROR, ("prefs",), "偏好互斥规则", _prefs),
)
HARDWARE_RULES = {
    "gpu.backend",
    "gpu.vendor",
    "screen.panel",
    "screen.dpr",
    "screen.depth",
    "cpu.cores",
    "memory.grid",
    "hardware.tier",
    "os.supported",
}
REGION_RULES = {"timezone.egress", "language.egress"}


def run(env, ctx) -> list[Issue]:
    v = derive.view(env, ctx)
    out: list[Issue] = []
    for rule in RULES:
        out.extend(rule.fn(rule, env, ctx, v))
    return out
