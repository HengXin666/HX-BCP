"""Agent page operations, connect configs and idempotent start over REST and MCP, CDP replaced by a recording fake.

Agent Note: .agents/notes/implemented/feature/2026-12-30-agent-page-ops.md
"""

from __future__ import annotations

import base64
import json
import os

import lane
import pytest

import hxbr_testenv
from hx_browser import api_connect, api_env_ops, api_page, cdp, envview
from hx_browser.models import RuntimeInfo

API = "/api/v1"
PNG = b"\x89PNG\r\n\x1a\nfake"
WS = "ws://127.0.0.1:9333/devtools/page/T1"
BROWSER_WS = "ws://127.0.0.1:9333/devtools/browser/B1"


class FakeConn:
    """Records every CDP call, answers the few the page routes need."""

    sent: list[tuple[str, dict]] = []
    values: dict[str, object] = {}

    def __init__(self, ws_url: str):
        self.ws_url = ws_url

    async def connect(self, timeout: float = 8.0):
        return self

    async def close(self):
        pass

    async def send(self, method: str, params: dict | None = None, timeout: float = 30.0):
        params = params or {}
        FakeConn.sent.append((method, params))
        if method == "Runtime.evaluate":
            expr = params["expression"]
            if "readyState" in expr:
                value = {"url": "https://example.com/", "title": "Example Domain", "ready": "complete"}
            elif "inline: 'center'" in expr:
                value = None if "#missing" in expr else {"x": 10.5, "y": 20.0}
            elif "el.focus()" in expr:
                value = "#missing" not in expr
            else:
                value = FakeConn.values.get("eval", 42)
            return {"result": {"type": "object", "value": value}}
        if method == "Page.captureScreenshot":
            return {"data": base64.b64encode(PNG).decode()}
        if method == "Page.navigate":
            return {"frameId": "F1"}
        if method == "Target.createTarget":
            return {"targetId": "T2"}
        return {}


@pytest.fixture
def c(tmp_path):
    with hxbr_testenv.client(tmp_path) as client:
        yield client


@pytest.fixture
def running(c, monkeypatch):
    """A browser of project test with a fake runtime on CDP port 9333."""
    env = c.post(API + "/environments", json={"name": "page"}).json()["data"]
    rt = RuntimeInfo(pid=os.getpid(), debug_port=9333, cdp_http="http://127.0.0.1:9333", kernel="chromium")
    lookup = lambda env_id: rt if env_id == env["id"] else None  # noqa: E731
    for mod in (api_page, api_env_ops, api_connect, envview):
        monkeypatch.setattr(mod, "get_runtime", lookup)

    async def targets(port, path):
        return [{"id": "T1", "type": "page", "url": "about:blank", "title": "", "webSocketDebuggerUrl": WS}]

    async def first_page(port, timeout=15.0):
        return WS

    async def browser_ws(port, timeout=8.0):
        return BROWSER_WS

    monkeypatch.setattr(cdp, "_get_json_any", targets)
    monkeypatch.setattr(cdp, "find_page_ws", first_page)
    monkeypatch.setattr(cdp, "get_browser_ws", browser_ws)
    monkeypatch.setattr(cdp, "CdpConnection", FakeConn)
    FakeConn.sent, FakeConn.values = [], {}
    return env["id"]


def _methods():
    return [m for m, _ in FakeConn.sent]


def test_page_routes_refuse_a_stopped_browser(c):
    env = c.post(API + "/environments", json={"name": "idle"}).json()["data"]
    r = c.get(API + "/environments/%s/page/snapshot" % env["id"])
    assert r.status_code == 200 and r.json()["code"] == -1 and "未运行" in r.json()["msg"]


def test_navigate_waits_for_load_and_names_the_tab(c, running):
    r = c.post(API + "/environments/%s/page/navigate" % running, json={"url": "https://example.com"}).json()
    assert r["code"] == 0, r
    assert r["data"] == {"target_id": "T1", "url": "https://example.com/", "title": "Example Domain", "ready": "complete"}
    assert ("Page.navigate", {"url": "https://example.com"}) in FakeConn.sent


def test_navigate_new_tab_creates_a_target(c, running, monkeypatch):
    async def targets(port, path):
        return [{"id": "T2", "type": "page", "url": "about:blank", "title": "", "webSocketDebuggerUrl": WS[:-2] + "T2"}]

    monkeypatch.setattr(cdp, "_get_json_any", targets)
    r = c.post(API + "/environments/%s/page/navigate" % running, json={"url": "https://a.test", "new_tab": True}).json()
    assert r["code"] == 0 and r["data"]["target_id"] == "T2"
    assert "Target.createTarget" in _methods()


def test_click_uses_real_mouse_events_at_the_center(c, running):
    r = c.post(API + "/environments/%s/page/click" % running, json={"selector": "#go"}).json()
    assert r["code"] == 0 and r["data"]["x"] == 10.5
    mouse = [p["type"] for m, p in FakeConn.sent if m == "Input.dispatchMouseEvent"]
    assert mouse == ["mouseMoved", "mousePressed", "mouseReleased"]
    miss = c.post(API + "/environments/%s/page/click" % running, json={"selector": "#missing"}).json()
    assert miss["code"] == -1 and "#missing" in miss["msg"]


def test_type_inserts_text_and_submits(c, running):
    r = c.post(API + "/environments/%s/page/type" % running, json={"selector": "#q", "text": "hi", "submit": True}).json()
    assert r["code"] == 0 and r["data"] == {"typed": 2, "submitted": True}
    assert ("Input.insertText", {"text": "hi"}) in FakeConn.sent
    keys = [p["type"] for m, p in FakeConn.sent if m == "Input.dispatchKeyEvent"]
    assert keys == ["keyDown", "keyUp"]


def test_evaluate_returns_the_value(c, running):
    FakeConn.values["eval"] = {"n": 1}
    r = c.post(API + "/environments/%s/page/evaluate" % running, json={"expression": "({n: 1})"}).json()
    assert r == {"code": 0, "msg": "success", "data": {"value": {"n": 1}}}


def test_screenshot_binary_and_base64(c, running):
    r = c.get(API + "/environments/%s/screenshot" % running)
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content == PNG
    j = c.get(API + "/environments/%s/screenshot" % running, params={"encoding": "base64", "format": "jpeg"}).json()
    assert j["data"]["mime"] == "image/jpeg" and base64.b64decode(j["data"]["data"]) == PNG
    shot = [p for m, p in FakeConn.sent if m == "Page.captureScreenshot"]
    assert shot[-1] == {"format": "jpeg", "quality": 80}


def test_storage_export_and_import_run_in_the_page(c, running):
    FakeConn.values["eval"] = {"origin": "https://a.test", "local": {"k": "v"}, "session": {}}
    assert c.get(API + "/environments/%s/storage" % running).json()["data"]["local"] == {"k": "v"}
    c.put(API + "/environments/%s/storage" % running, json={"local": {"a": "1"}, "clear": True})
    script = FakeConn.sent[-1][1]["expression"]
    assert '"local": {"a": "1"}' in script and '"clear": true' in script


def test_start_on_a_running_browser_returns_its_runtime(c, running, monkeypatch):
    async def boom(*a, **k):
        raise AssertionError("must not launch twice")

    monkeypatch.setattr(api_env_ops, "check_proxy", boom)
    monkeypatch.setattr(api_env_ops.manager(), "start", boom)
    r = c.post(API + "/environments/%s/start" % running).json()
    assert r["code"] == 0 and r["data"]["already_running"] is True
    assert r["data"]["runtime"]["cdp_http"] == "http://127.0.0.1:9333"
    assert r["data"]["runtime"]["cdp_ws"] == BROWSER_WS


def test_connect_fills_project_and_keeps_the_key_out(c):
    d = c.get(API + "/connect").json()["data"]
    assert d["project"] == hxbr_testenv.TEST_PROJECT
    cfg = json.loads(d["mcp"]["mcp_json"])["mcpServers"]["hx-browser"]
    assert cfg["url"].endswith("/mcp") and cfg["headers"]["x-api-key"] == "${HXB_API_KEY}"
    assert hxbr_testenv.TEST_KEY not in json.dumps(d)


def test_env_connect_gives_cdp_and_page_mcp_config(c, running):
    d = c.get(API + "/environments/%s/connect" % running).json()["data"]
    assert d["running"] and d["cdp_ws"] == BROWSER_WS and d["cdp_port"] == 9333
    pw = json.loads(d["snippets"]["playwright_mcp_json"])["mcpServers"]["playwright-" + running]
    assert pw["args"][-2:] == ["--cdp-endpoint", "http://127.0.0.1:9333"]
    assert '"X-BCP-Project": "test"' in d["snippets"]["playwright_python"]


def test_other_project_can_not_touch_the_page(c, running):
    other = {lane.HEADER_PROJECT: "other", "x-api-key": hxbr_testenv.TEST_KEY}
    r = c.get(API + "/environments/%s/screenshot" % running, headers=other)
    assert r.status_code == 403 and r.json()["code"] == "lane_forbidden"
    r = c.get(API + "/environments/%s/connect" % running, headers=other)
    assert r.status_code == 403


def _mcp(c, name, args):
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}
    return c.post("/mcp", json=body).json()["result"]


def test_mcp_page_tools(c, running):
    listed = c.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).json()["result"]["tools"]
    names = {t["name"] for t in listed}
    assert {"page_navigate", "page_snapshot", "page_click", "page_type", "page_screenshot", "connect_info"} <= names
    shot = _mcp(c, "page_screenshot", {"project": "test", "env_id": running})
    assert shot["isError"] is False and shot["content"][0]["type"] == "image"
    assert base64.b64decode(shot["content"][0]["data"]) == PNG
    typed = _mcp(c, "page_type", {"project": "test", "env_id": running, "selector": "#q", "text": "x"})
    assert typed["isError"] is False and json.loads(typed["content"][0]["text"])["data"]["typed"] == 1
