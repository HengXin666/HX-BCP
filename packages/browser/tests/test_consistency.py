"""Consistency engine: each rule fires on its contradiction and is quiet on a real device; fix and generate converge.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

import random

import pytest

import hxbr_testenv  # noqa: F401
from hx_browser import consistency
from hx_browser.consistency import derive, devices, rules
from hx_browser.fingerprint import gen_random_fingerprint

US = {"ip": "203.0.113.7", "country": "US", "timezone": "America/Chicago"}
CTX = {"egress": US, "kernel": {"family": "blink", "major": 146}, "host_os": "Linux"}
CTX_NEW = {**CTX, "kernel": {"family": "blink", "major": 150}}
UA = "Mozilla/5.0 (%s) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%d.0.0.0 Safari/537.36"


def clean(**fp) -> dict:
    """A Linux desktop on its own host, aligned with the US egress."""
    base = consistency.generate(
        {"device": "linux-desktop-rtx3060", "egress": US, "host_os": "Linux", "major": 146, "seed": 1}
    )["profile"]
    base["fingerprint"].update(fp)
    return base


def rule_ids(profile: dict, ctx: dict = CTX, severity: str = "") -> set[str]:
    return {i["rule"] for i in consistency.check(profile, ctx)["issues"] if not severity or i["severity"] == severity}


def test_real_device_is_clean():
    out = consistency.check(clean(), CTX)
    assert out["ok"] and out["issues"] == [] and out["device"] == "linux-desktop-rtx3060"


@pytest.mark.parametrize(
    "fp, rule",
    [
        ({"user_agent": UA % ("X11; Linux x86_64", 150)}, "ua.kernel"),
        ({"user_agent": UA % ("Windows NT 10.0; Win64; x64", 146)}, "ua.os"),
        ({"device_type": "mobile"}, "os.supported"),
        ({"webgl_renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)"}, "gpu.backend"),
        ({"webgl_vendor": "Google Inc. (AMD)"}, "gpu.vendor"),
        ({"resolution": "1920x1080", "device_scale_factor": 1.25}, "screen.panel"),
        ({"device_scale_factor": 1.1}, "screen.dpr"),
        ({"color_depth": 30}, "screen.depth"),
        ({"hardware_concurrency": 7}, "cpu.cores"),
        ({"device_memory": 16}, "memory.grid"),
        ({"hardware_concurrency": 32, "device_memory": 2}, "hardware.tier"),
        ({"os": "Windows"}, "host.os"),
        ({"timezone": "Asia/Shanghai"}, "timezone.egress"),
        ({"language": "zh-CN,zh"}, "language.egress"),
        ({"language": "en-US"}, "language.format"),
        ({"webrtc_mode": "real"}, "webrtc.guard"),
        ({"webrtc_public_ip": "198.51.100.1"}, "webrtc.public_ip"),
    ],
)
def test_each_rule_fires(fp, rule):
    assert rule in rule_ids(clean(**fp))


def test_profile_level_rules():
    p = clean()
    p["prefs"]["font_isolation"] = "inherit"
    p["country"] = "JP"
    assert {"fonts.isolation", "country.egress"} <= rule_ids(p)
    p = clean()
    p["prefs"].update(language_mode="custom", languages=[])
    assert "prefs.valid" in rule_ids(p)


def test_registry_covers_every_rule_id():
    ids = [r.id for r in rules.RULES]
    assert len(ids) == len(set(ids)) == 20
    assert {r.group for r in rules.RULES} <= set(rules.GROUPS)


def test_memory_grid_follows_kernel_major():
    assert derive.memory_grid("blink", 146)[-1] == 8 and derive.memory_grid("blink", 147)[-1] == 32
    assert derive.reported_memory(64, "blink", 150) == 32 and derive.reported_memory(16, "blink", 146) == 8
    assert derive.reported_memory(6, "blink", 150) == 4 and derive.reported_memory(8, "gecko", 150) == 0
    assert "memory.grid" not in rule_ids(clean(device_memory=16), CTX_NEW)


def test_same_offset_timezone_is_only_a_warning():
    sev = {i["rule"]: i["severity"] for i in consistency.check(clean(timezone="America/Indiana/Knox"), CTX)["issues"]}
    assert sev["timezone.egress"] == "warn"
    assert {i["rule"]: i["severity"] for i in consistency.check(clean(timezone="Asia/Tokyo"), CTX)["issues"]}[
        "timezone.egress"
    ] == "error"


def test_no_egress_downgrades_region_rules():
    p = clean(timezone="")
    p["country"] = ""
    out = consistency.check(p, {**CTX, "egress": None})
    assert out["ok"] and {i["severity"] for i in out["issues"]} == {"info"}


def test_custom_mode_patches_the_owning_field():
    p = clean()
    p["prefs"].update(timezone_mode="custom", timezone="Asia/Tokyo", language_mode="custom", languages=["ja-JP", "ja"])
    out = consistency.fix(p, CTX)
    assert out["profile"]["prefs"]["timezone"] == "America/Chicago"
    assert out["profile"]["prefs"]["languages"] == ["en-US", "en"]
    assert not [i for i in out["remaining"] if i["severity"] == "error"]


def test_firefox_strict_mode_keeps_utc():
    p = clean(kernel="firefox", browser="flower", timezone="UTC")
    p["prefs"]["firefox_resist_fingerprinting"] = True
    assert "timezone.egress" not in rule_ids(p, {**CTX, "kernel": {"family": "gecko"}})


@pytest.mark.parametrize("seed", range(60))
def test_fix_converges_on_legacy_random_profiles(seed):
    random.seed(seed)
    fp = gen_random_fingerprint("sun", None, random.choice(["JP", "DE", "US", ""]))
    fp.pop("_fp")
    out = consistency.fix({"fingerprint": fp}, CTX)
    assert not [i for i in out["remaining"] if i["severity"] != "info"], out["remaining"]
    assert out["device"]
    assert consistency.fix(out["profile"], CTX)["applied"] == []


@pytest.mark.parametrize(
    "os_name, family",
    [("Linux", "blink"), ("Windows", "blink"), ("macOS", "blink"), ("macOS", "webkit"), ("Linux", "gecko")],
)
def test_generate_is_clean_for_every_os(os_name, family):
    for seed in range(20):
        g = consistency.generate(
            {"os": os_name, "family": family, "egress": US, "host_os": os_name, "seed": seed, "major": 150}
        )
        assert not [i for i in g["issues"] if i["severity"] != "info"], (seed, g["issues"])
        assert devices.by_id(g["device"]).os == os_name


def test_generate_is_deterministic_and_follows_egress_without_one():
    a = consistency.generate({"seed": 7, "host_os": "Linux"})
    assert a == consistency.generate({"seed": 7, "host_os": "Linux"})
    prefs = a["profile"]["prefs"]
    assert prefs["timezone_mode"] == "ip" and prefs["language_mode"] == "ip"
    jp = consistency.generate({"seed": 7, "host_os": "Linux", "country": "JP"})["profile"]
    assert jp["fingerprint"]["timezone"] == "Asia/Tokyo" and jp["fingerprint"]["language"].startswith("ja-JP")
    assert jp["prefs"]["font_isolation"] == "strict"
    cn = consistency.generate({"seed": 7, "host_os": "Linux", "country": "CN"})["profile"]
    assert cn["prefs"]["font_isolation"] == "baseline"


def test_generate_rejects_impossible_combination():
    with pytest.raises(ValueError):
        consistency.generate({"os": "Windows", "family": "webkit", "device": "win-desktop-rtx3060"})


def test_devices_are_internally_consistent():
    for d in devices.DEVICES:
        p = consistency.generate({"device": d.id, "egress": US, "host_os": d.os, "family": d.families[0], "major": 150})
        assert p["device"] == d.id
        assert not [i for i in p["issues"] if i["severity"] != "info"], (d.id, p["issues"])
