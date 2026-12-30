"""Launch gate: a proxied browser whose timezone or language contradicts its own egress does not start.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md

Only custom upstreams are gated, the P layer or any other proxy, because there the egress differs from the host on
purpose. Direct and system routes exit where the host is. A failed egress probe never blocks, it becomes a warning.
"""

from __future__ import annotations

from .. import leakproof, netcheck
from ..proxy_link import upstream_of
from . import engine, rules

FIX_HINT = (
    '一键对齐: POST /api/v1/environments/%s/consistency/fix {"apply": true}, 或把语言与时区设为跟随出口 IP; '
    "确认要这样启动请在 leak_ack 里带上 " + leakproof.REGION_MISMATCH
)


def gated(env) -> bool:
    return upstream_of(env.proxy) is not None and leakproof.REGION_MISMATCH not in (env.leak_ack or [])


async def egress_for(env, region: dict, warnings: list[str]) -> dict:
    """Region already probed for ip mode, else probe now through the browser's own path, {} when that fails."""
    if region:
        return region
    try:
        found = await netcheck.lookup_region(env)
    except Exception as e:  # noqa: BLE001
        warnings.append("出口探测失败, 未做时区语言自洽检查: %s" % e)
        return {}
    env.last_region = found
    return found


def conflicts(view, region: dict) -> list[str]:
    """Region errors of the launch view against the probed egress."""
    if not region.get("country"):
        return []
    context = {
        "egress": {"ip": region.get("ip", ""), "country": region["country"], "timezone": region.get("timezone", "")}
    }
    out = engine.check(engine.dump_profile(view), context)
    return [i["message"] for i in out["issues"] if i["rule"] in rules.REGION_RULES and i["severity"] == rules.ERROR]


async def check_launch(env, view, region: dict, warnings: list[str]) -> None:
    """Raise ValueError when the launch view contradicts the egress, see the module note."""
    if not gated(env):
        return
    found = await egress_for(env, region, warnings)
    msgs = conflicts(view, found)
    if msgs:
        raise ValueError("指纹与代理出口不自洽, 已拒绝启动: " + "; ".join(msgs) + ". " + FIX_HINT % env.id)
