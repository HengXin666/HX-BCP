"""Consistency over HTTP, CLI and the launch gate; egress probes are faked, nothing leaves the process.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

import asyncio
import io
import json
import sys

import pytest

import hxbr_testenv
from hx_browser import guard, launch_hooks, leakproof, netcheck
from hx_browser.consistency import cli, gate
from hx_browser.models import Environment, Fingerprint

API = "/api/v1"
US = {"ip": "203.0.113.7", "country": "US", "timezone": "America/Chicago", "languages": "en-US,en"}


@pytest.fixture
def region(monkeypatch):
    calls = []

    async def fake(env):
        calls.append(env.id)
        return dict(US, checked_at=1)

    monkeypatch.setattr(netcheck, "lookup_region", fake)
    return calls


@pytest.fixture
def c(tmp_path, region):
    with hxbr_testenv.client(tmp_path) as client:
        yield client


def _data(r) -> dict:
    body = r.json()
    assert body["code"] == 0, body
    return body["data"]


def test_tables_and_pure_endpoints(c):
    assert len(_data(c.get(API + "/consistency/rules"))) == 20
    assert {d["os"] for d in _data(c.get(API + "/consistency/devices?os=Windows"))} == {"Windows"}
    gen = _data(
        c.post(API + "/consistency/generate", json={"constraints": {"seed": 3, "egress": US, "host_os": "Linux"}})
    )
    out = _data(
        c.post(
            API + "/consistency/check", json={"profile": gen["profile"], "context": {"egress": US, "host_os": "Linux"}}
        )
    )
    assert out["ok"] and out["device"] == gen["device"]
    bad = gen["profile"]
    bad["fingerprint"]["timezone"] = "Asia/Tokyo"
    fixed = _data(
        c.post(API + "/consistency/fix", json={"profile": bad, "context": {"egress": US, "host_os": "Linux"}})
    )
    assert fixed["profile"]["fingerprint"]["timezone"] == "America/Chicago"
    r = c.post(
        API + "/consistency/generate", json={"constraints": {"family": "webkit", "device": "win-desktop-rtx3060"}}
    )
    assert r.json()["code"] != 0


def test_environment_fix_applies_and_uses_probe(c, region):
    env = _data(
        c.post(
            API + "/environments",
            json={"name": "jp", "country": "JP", "fingerprint": {"timezone": "Asia/Tokyo", "language": "ja-JP,ja"}},
        )
    )
    stored = _data(c.post(API + "/environments/%s/consistency/check" % env["id"], json={}))
    assert stored["egress_source"] == "country" and region == []
    probed = _data(c.post(API + "/environments/%s/consistency/check" % env["id"], json={"probe_egress": True}))
    assert probed["egress_source"] == "probe" and not probed["ok"]
    dry = _data(c.post(API + "/environments/%s/consistency/fix" % env["id"], json={}))
    assert dry["egress_source"] == "last_region" and not dry["applied_to_env"]
    done = _data(c.post(API + "/environments/%s/consistency/fix" % env["id"], json={"apply": True}))
    assert done["applied_to_env"]
    after = _data(c.get(API + "/environments/%s" % env["id"]))
    assert after["fingerprint"]["timezone"] == "America/Chicago" and after["fingerprint"]["language"].startswith(
        "en-US"
    )
    assert after["country"] == "US"


def test_cli_check_exit_codes(monkeypatch, capsys):
    monkeypatch.setattr(sys, "stdin", io.StringIO(json.dumps({"fingerprint": {"timezone": "Asia/Shanghai"}})))
    code = cli.main(["consistency", "check", "--egress-country", "US", "--host-os", "Linux"])
    out = json.loads(capsys.readouterr().out)
    assert code == cli.EXIT_ERROR and not out["ok"]
    assert (
        cli.main(["consistency", "generate", "--seed", "1", "--country", "DE", "--host-os", "Linux"]) == cli.EXIT_CLEAN
    )
    gen = json.loads(capsys.readouterr().out)
    assert gen["profile"]["fingerprint"]["timezone"] == "Europe/Berlin"


def proxied(**fp) -> Environment:
    env = Environment(id="gate1", name="gate1", fingerprint=Fingerprint(**fp))
    env.proxy.type, env.proxy.host, env.proxy.port = "http", "127.0.0.1", 9
    return env


def test_gate_blocks_contradiction_and_allows_aligned(region):
    with pytest.raises(ValueError) as err:
        asyncio.run(gate.check_launch(proxied(timezone="Asia/Tokyo"), proxied(timezone="Asia/Tokyo"), {}, []))
    assert "Asia/Tokyo" in str(err.value) and "consistency/fix" in str(err.value)
    ok = proxied(timezone="America/Chicago", language="en-US,en")
    asyncio.run(gate.check_launch(ok, ok, {}, []))
    acked = proxied(timezone="Asia/Tokyo")
    acked.leak_ack = [leakproof.REGION_MISMATCH]
    asyncio.run(gate.check_launch(acked, acked, {}, []))


def test_gate_skips_direct_and_survives_probe_failure(monkeypatch):
    direct = Environment(id="d", fingerprint=Fingerprint(timezone="Asia/Tokyo"))
    asyncio.run(gate.check_launch(direct, direct, {}, []))

    async def down(env):
        raise RuntimeError("offline")

    monkeypatch.setattr(netcheck, "lookup_region", down)
    warnings: list[str] = []
    env = proxied(timezone="Asia/Tokyo")
    asyncio.run(gate.check_launch(env, env, {}, warnings))
    assert warnings and "offline" in warnings[0]


def test_prepare_refuses_before_relay(tmp_path, region):
    hxbr_testenv.isolate(tmp_path)
    env = proxied(timezone="Asia/Tokyo")
    with pytest.raises(ValueError):
        asyncio.run(launch_hooks.prepare(env, tmp_path / "p"))
    assert env.last_region["country"] == "US"


def test_region_ack_survives_leak_check():
    env = Environment(leak_ack=[leakproof.REGION_MISMATCH], fingerprint=Fingerprint(webrtc_mode="proxy"))
    env.prefs.isolation = "sandbox"
    assert leakproof.check(env, {"leak_ack": [leakproof.REGION_MISMATCH]}) == []
    assert leakproof.REGION_MISMATCH in env.leak_ack


def test_injection_reports_memory_on_the_kernel_grid(tmp_path):
    exe = tmp_path / "chrome146"
    exe.write_text("#!/bin/sh\necho 'Chromium 146.0.7680.31'\n")
    exe.chmod(0o755)
    env = Environment(id="m", fingerprint=Fingerprint(kernel="chromium", device_memory=32))
    assert guard._fp_json_for(env, False, None, str(exe))["device_memory"] == 8
    assert guard._fp_json_for(env, False, None, "")["device_memory"] == 32
