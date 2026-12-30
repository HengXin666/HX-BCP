"""Fingerprint consistency endpoints, shapes in docs/reference/consistency-api.md.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from . import consistency, lane_guard
from .api_common import fail, ok, store
from .config import settings_manager
from .consistency import context as cctx
from .models import Fingerprint
from .prefs import ProfilePrefs

router = APIRouter(prefix="/api/v1")


def _with_host(context: dict | None) -> dict:
    out = dict(context or {})
    out.setdefault("host_os", cctx.host_os())
    return out


@router.get("/consistency/rules")
async def rules():
    return ok(consistency.rules_table())


@router.get("/consistency/devices")
async def device_list(os: str = "", family: str = ""):
    return ok(consistency.devices_table(os, family))


@router.post("/consistency/check")
async def check(payload: dict):
    return ok(consistency.check(payload.get("profile") or {}, _with_host(payload.get("context"))))


@router.post("/consistency/fix")
async def fix(payload: dict):
    return ok(consistency.fix(payload.get("profile") or {}, _with_host(payload.get("context"))))


@router.post("/consistency/generate")
async def generate(payload: dict):
    constraints = dict(payload.get("constraints") or {})
    constraints.setdefault("host_os", cctx.host_os())
    try:
        return ok(consistency.generate(constraints))
    except ValueError as e:
        return fail(str(e))


async def _env_context(env_id: str, probe: bool):
    env = store().get_env(env_id)
    if not env:
        raise HTTPException(404, "环境不存在")
    try:
        context = await cctx.context_for(env, settings_manager.load(), probe)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, "出口探测失败: %s" % e) from e
    if probe:
        store().update_env(env)
    return env, context


@router.post("/environments/{env_id}/consistency/check")
async def env_check(env_id: str, payload: dict | None = None):
    env, context = await _env_context(env_id, bool((payload or {}).get("probe_egress")))
    return ok(consistency.check(consistency.engine.dump_profile(env), context))


@router.post("/environments/{env_id}/consistency/fix")
async def env_fix(env_id: str, payload: dict | None = None):
    payload = payload or {}
    env, context = await _env_context(env_id, bool(payload.get("probe_egress")))
    out = consistency.fix(consistency.engine.dump_profile(env), context)
    if payload.get("apply") and out["applied"]:
        if not lane_guard.writable(env):
            return fail("this lane may not change this browser", status=403)
        fixed = out["profile"]
        env.fingerprint = Fingerprint(**fixed["fingerprint"])
        env.prefs = ProfilePrefs(**fixed["prefs"])
        env.country = fixed["country"]
        store().update_env(env)
        store().add_log("env.consistency_fix", {"id": env.id, "fields": sorted({a["field"] for a in out["applied"]})})
    out["applied_to_env"] = bool(payload.get("apply") and out["applied"])
    return ok(out)
