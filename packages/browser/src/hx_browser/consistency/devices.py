"""Real device presets, each row is one machine taken as a whole, so generate and fix never mix parts.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

from .. import mac_models

BLINK, GECKO, WEBKIT = "blink", "gecko", "webkit"
WINDOWS, MACOS, LINUX = "Windows", "macOS", "Linux"
OSES = (WINDOWS, MACOS, LINUX)


@dataclass(frozen=True)
class Device:
    """width and height are CSS pixels, what screen.width reads, the panel is width * dpr."""

    id: str
    name: str
    os: str
    families: tuple[str, ...]
    width: int
    height: int
    dpr: float
    color_depth: int
    cores: int
    memory_gb: int
    webgl_vendor: str
    webgl_renderer: str

    @property
    def resolution(self) -> str:
        return "%dx%d" % (self.width, self.height)

    def public(self) -> dict:
        out = asdict(self)
        out["families"] = list(self.families)
        out["resolution"] = self.resolution
        return out


def _d3d(vendor: str, gpu: str) -> tuple[str, str]:
    return "Google Inc. (%s)" % vendor, "ANGLE (%s, %s Direct3D11 vs_5_0 ps_5_0, D3D11)" % (vendor, gpu)


def _gl(vendor: str, gpu: str, gl: str = "OpenGL 4.5") -> tuple[str, str]:
    return "Google Inc. (%s)" % vendor, "ANGLE (%s, %s, %s)" % (vendor, gpu, gl)


def _win(id_, name, w, h, dpr, cores, mem, gpu) -> Device:
    return Device(id_, name, WINDOWS, (BLINK, GECKO), w, h, dpr, 24, cores, mem, *gpu)


def _linux(id_, name, w, h, dpr, cores, mem, gpu) -> Device:
    return Device(id_, name, LINUX, (BLINK, GECKO), w, h, dpr, 24, cores, mem, *gpu)


WINDOWS_DEVICES = (
    _win(
        "win-desktop-rtx3060",
        "Windows desktop i5-12400 RTX 3060 1080p",
        1920,
        1080,
        1.0,
        12,
        16,
        _d3d("NVIDIA", "NVIDIA GeForce RTX 3060"),
    ),
    _win(
        "win-desktop-rtx4070",
        "Windows desktop i5-13600K RTX 4070 1440p",
        2560,
        1440,
        1.0,
        20,
        32,
        _d3d("NVIDIA", "NVIDIA GeForce RTX 4070"),
    ),
    _win(
        "win-desktop-rx6600",
        "Windows desktop Ryzen 5 5600 RX 6600 1080p",
        1920,
        1080,
        1.0,
        12,
        16,
        _d3d("AMD", "AMD Radeon RX 6600"),
    ),
    _win(
        "win-desktop-gtx1660ti",
        "Windows desktop i7-9700 GTX 1660 Ti 1080p",
        1920,
        1080,
        1.0,
        8,
        16,
        _d3d("NVIDIA", "NVIDIA GeForce GTX 1660 Ti"),
    ),
    _win(
        "win-laptop-irisxe",
        "Windows laptop i5-1135G7 Iris Xe 1080p at 125%",
        1536,
        864,
        1.25,
        8,
        16,
        _d3d("Intel", "Intel(R) Iris(R) Xe Graphics"),
    ),
    _win(
        "win-laptop-uhd620",
        "Windows laptop i5-8250U UHD 620 1080p at 125%",
        1536,
        864,
        1.25,
        8,
        8,
        _d3d("Intel", "Intel(R) UHD Graphics 620"),
    ),
    _win(
        "win-laptop-hd620",
        "Windows laptop i5-7200U HD 620 768p",
        1366,
        768,
        1.0,
        4,
        8,
        _d3d("Intel", "Intel(R) HD Graphics 620"),
    ),
    _win(
        "win-laptop-2k-irisxe",
        "Windows laptop i7-1260P Iris Xe 2560x1600 at 150%",
        1707,
        1067,
        1.5,
        16,
        16,
        _d3d("Intel", "Intel(R) Iris(R) Xe Graphics"),
    ),
)

LINUX_DEVICES = (
    _linux(
        "linux-desktop-rtx3060",
        "Linux desktop i5-12400 RTX 3060 1080p",
        1920,
        1080,
        1.0,
        12,
        32,
        _gl("NVIDIA", "NVIDIA GeForce RTX 3060"),
    ),
    _linux(
        "linux-desktop-gtx1660ti",
        "Linux desktop i7-9700 GTX 1660 Ti 1080p",
        1920,
        1080,
        1.0,
        8,
        16,
        _gl("NVIDIA", "NVIDIA GeForce GTX 1660 Ti"),
    ),
    _linux(
        "linux-desktop-rx6600",
        "Linux desktop Ryzen 7 5800X RX 6600 1440p",
        2560,
        1440,
        1.0,
        16,
        32,
        _gl("AMD", "AMD Radeon RX 6600"),
    ),
    _linux(
        "linux-laptop-uhd630",
        "Linux laptop i7-10750H UHD 630 1080p",
        1920,
        1080,
        1.0,
        12,
        16,
        _gl("Intel", "Mesa Intel(R) UHD Graphics 630 (CML)", "OpenGL 4.6"),
    ),
    _linux(
        "linux-laptop-xe",
        "Linux laptop i5-1135G7 Xe 1920x1200",
        1920,
        1200,
        1.0,
        8,
        16,
        _gl("Intel", "Mesa Intel(R) Xe Graphics (TGL LP)", "OpenGL 4.6"),
    ),
)


def _mac_blink(m: mac_models.MacModel) -> Device:
    """Chrome on Apple Silicon, ANGLE Metal renderer, P3 panels report colorDepth 30, cores are the real count."""
    vendor = "Google Inc. (Apple)"
    renderer = "ANGLE (Apple, ANGLE Metal Renderer: %s, Unspecified Version)" % m.chip
    memory = 8 if m.cpu_cores <= 8 else 16 if m.cpu_cores <= 12 else 32
    depth = 30 if m.display_p3 else 24
    return Device(
        "mac-" + m.id,
        m.name,
        MACOS,
        (BLINK, GECKO),
        m.screen_w,
        m.screen_h,
        float(m.scale),
        depth,
        m.cpu_cores,
        memory,
        vendor,
        renderer,
    )


def _mac_webkit(m: mac_models.MacModel) -> Device:
    """Safari freezes hardwareConcurrency to 4 or 8 and the WebGL strings to Apple GPU, no deviceMemory."""
    depth = 30 if m.display_p3 else 24
    return Device(
        "safari-" + m.id,
        m.name + " Safari",
        MACOS,
        (WEBKIT,),
        m.screen_w,
        m.screen_h,
        float(m.scale),
        depth,
        mac_models.web_cpu_cores(m.cpu_cores),
        0,
        mac_models.WEBGL_VENDOR,
        mac_models.WEBGL_RENDERER,
    )


MAC_DEVICES = tuple(_mac_blink(m) for m in mac_models.MODELS)
SAFARI_DEVICES = tuple(_mac_webkit(m) for m in mac_models.MODELS)
DEVICES: tuple[Device, ...] = WINDOWS_DEVICES + LINUX_DEVICES + MAC_DEVICES + SAFARI_DEVICES
_BY_ID = {d.id: d for d in DEVICES}


def by_id(device_id: str) -> Device | None:
    return _BY_ID.get((device_id or "").strip().lower())


def matching(os_name: str = "", family: str = "") -> list[Device]:
    """Presets for this os and kernel family, empty arguments match everything."""
    return [d for d in DEVICES if (not os_name or d.os == os_name) and (not family or family in d.families)]


def panels() -> set[tuple[int, int]]:
    """Physical panel sizes the presets cover, used to tell a real screen from an invented one."""
    return {(round(d.width * d.dpr), round(d.height * d.dpr)) for d in DEVICES}
