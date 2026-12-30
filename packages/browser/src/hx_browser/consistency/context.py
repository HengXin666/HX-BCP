"""Boundary side of the engine: the context of a stored environment, host os, real kernel major and P layer egress.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

from pathlib import Path

from .. import cloak, guard, kernels, netcheck
from .devices import LINUX, MACOS, WINDOWS

HOST_OS = {"linux": LINUX, "macos": MACOS, "windows": WINDOWS}


def host_os() -> str:
    return HOST_OS[cloak.host_platform()]


def kernel_of(env, settings) -> dict:
    """Family and real major of the kernel this environment starts, major 0 when the binary is missing."""
    family = kernels.family_of(env)
    exe = kernels.resolve_executable(env, settings) if settings is not None else ""
    major = guard.kernel_major(exe) if family == kernels.BLINK and exe and Path(exe).exists() else ""
    return {"family": family, "major": int(major or 0)}


def stored_egress(env) -> tuple[dict | None, str]:
    """Egress without the network: last probe result, then the country the environment declares."""
    lr = env.last_region or {}
    if lr.get("country"):
        return {"ip": lr.get("ip", ""), "country": lr["country"], "timezone": lr.get("timezone", "")}, "last_region"
    if env.country:
        return {"country": env.country}, "country"
    return None, "none"


async def probe_egress(env) -> tuple[dict, str]:
    """Egress through this environment's own proxy path, the same probe the launch uses; raises when it fails."""
    region = await netcheck.lookup_region(env)
    env.last_region = region
    return {"ip": region.get("ip", ""), "country": region["country"], "timezone": region.get("timezone", "")}, "probe"


async def context_for(env, settings, probe: bool = False) -> dict:
    egress, source = await probe_egress(env) if probe else stored_egress(env)
    return {"egress": egress, "kernel": kernel_of(env, settings), "host_os": host_os(), "egress_source": source}
