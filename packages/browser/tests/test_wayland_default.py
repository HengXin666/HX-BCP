"""Sandbox display default on a Wayland desktop, IME flags, nested env, CDP window verdict (no browser, no display).

Agent Note: .agents/notes/implemented/feature/2026-12-30-hxbrowser-sandbox-wayland-default.md
"""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from hx_browser import display_iso, window, xenv
from hx_browser.desktop import DisplayPlan
from hx_browser.models import Environment

SOCK = "/run/user/1000/wayland-0"


def _env(isolation="sandbox", window_system="auto", headless=False) -> Environment:
    env = Environment(name="t")
    env.prefs.isolation = isolation
    env.prefs.window_system = window_system
    env.fingerprint.headless = headless
    return env


def _desktop_plan() -> DisplayPlan:
    return DisplayPlan(
        display=":1",
        visible=True,
        source="desktop",
        source_detail="Xwayland#1",
        env={"DISPLAY": ":1", "XMODIFIERS": "@im=fcitx", "GTK_IM_MODULE": "fcitx", "PATH": "/usr/bin"},
    )


@pytest.fixture
def wl(monkeypatch):
    state = {"sock": SOCK}
    monkeypatch.setattr(display_iso, "wayland_socket", lambda: state["sock"])
    return state


@pytest.mark.parametrize(
    "env,plan,want",
    [
        (_env(), _desktop_plan(), True),
        (_env(), None, True),
        (_env(isolation="process"), _desktop_plan(), False),
        (_env(), DisplayPlan(source="xvfb", display=":99"), False),
        (_env(headless=True), _desktop_plan(), False),
        (_env(window_system="x11"), _desktop_plan(), False),
        (_env(isolation="process", window_system="wayland"), _desktop_plan(), True),
    ],
    ids=["sandbox-desktop", "sandbox-noplan", "process", "xvfb", "headless", "x11", "explicit-wayland"],
)
def test_auto_picks_wayland_only_for_sandbox_on_desktop(wl, env, plan, want):
    assert display_iso.wants_wayland(env, plan) is want


def test_auto_without_compositor_stays_x11(wl):
    wl["sock"] = ""
    assert not display_iso.wants_wayland(_env(), _desktop_plan())


def test_blocker_view_assumes_sandbox(wl):
    assert display_iso.wants_wayland(_env(isolation="process"), sandboxed=True)


def test_wayland_plan_binds_only_compositor_socket(wl, tmp_path):
    plan = _desktop_plan()
    display_iso.use_wayland("env_wl", plan)
    assert plan.source_detail == display_iso.WAYLAND_DETAIL + SOCK and plan.display == ""
    argv = ["chrome", display_iso.OZONE_WAYLAND]
    launch_env = {"DISPLAY": ":1", "XAUTHORITY": "/x"}
    args = display_iso.sandbox_args(plan, argv, launch_env)
    assert "DISPLAY" not in launch_env and "XAUTHORITY" not in launch_env
    assert args[-3:] == ["--bind", SOCK, "/run/hx-wayland/wayland-0"]
    assert not any(a.startswith("/tmp/.X11-unix") for a in args)


@pytest.mark.parametrize(
    "major,kwin,want",
    [
        ("146", True, [display_iso.IME_FLAG, "--wayland-text-input-version=1"]),
        ("146", False, [display_iso.IME_FLAG, "--wayland-text-input-version=3"]),
        ("120", True, [display_iso.IME_FLAG]),
        ("110", True, []),
        ("", False, [display_iso.IME_FLAG]),
    ],
)
def test_ime_flags_follow_kernel_major(major, kwin, want):
    assert display_iso.ime_args(major, kwin) == want


def test_nested_keeps_ime_env(monkeypatch, tmp_path):
    sock = tmp_path / "X7"
    sock.touch()
    monkeypatch.setattr(display_iso.shutil, "which", lambda name: "/usr/bin/Xephyr")
    monkeypatch.setattr(display_iso.xvfb, "pick_display", lambda: 7)
    monkeypatch.setattr(xenv, "socket_path", lambda n: sock)
    monkeypatch.setattr(display_iso.subprocess, "Popen", lambda *a, **k: SimpleNamespace(poll=lambda: None))
    monkeypatch.setattr(display_iso.xvfb, "PROCS", {})
    plan = _desktop_plan()
    display_iso.start_nested("env_nested", plan)
    assert plan.env == {"DISPLAY": ":7", "XMODIFIERS": "@im=fcitx", "GTK_IM_MODULE": "fcitx"}


def _verdict(monkeypatch, answers):
    seq = iter(answers)
    monkeypatch.setattr(window, "CDP_POLL_S", 0.01)

    async def fake(_port):
        got = next(seq)
        if isinstance(got, Exception):
            raise got
        return got

    monkeypatch.setattr(window, "_cdp_window", fake)
    return asyncio.run(window.cdp_window_verdict(9222, timeout=0.5))


def test_cdp_verdict_waits_for_a_sized_window(monkeypatch):
    ok, title, why, win = _verdict(
        monkeypatch,
        [ConnectionError("refused"), (3, {"width": 0, "height": 0}, ""), (3, {"width": 1280, "height": 820}, "New Tab")],
    )
    assert (ok, title, why, win) == (True, "New Tab", "", "cdp:3")


def test_cdp_verdict_reports_why_not_visible(monkeypatch):
    ok, _, why, win = _verdict(monkeypatch, [(5, {"width": 0, "height": 0}, "")] * 200)
    assert not ok and win == "" and "0" in why
