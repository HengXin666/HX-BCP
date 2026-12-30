"""Page operations on a running browser over CDP: pages, navigate, snapshot, click, type, evaluate, screenshot, storage.

Agent Note: .agents/notes/implemented/feature/2026-12-30-agent-page-ops.md
"""

from __future__ import annotations

import asyncio
import base64
import functools
import json
from typing import Any, Literal

from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import cdp, page_js
from .api_common import fail, ok
from .browser import get_runtime

router = APIRouter(prefix="/api/v1", tags=["B page"])
MIME = {"png": "image/png", "jpeg": "image/jpeg", "webp": "image/webp"}
NAV_WAIT_S = 15.0


class PageError(Exception):
    """A page operation could not run, msg goes back in the envelope."""


def _port(env_id: str) -> int:
    rt = get_runtime(env_id)
    if rt is None:
        raise PageError("环境未运行, 请先启动")
    if not rt.debug_port or not rt.cdp_http:
        raise PageError("内核 %s 不提供 CDP, 不能操作页面" % (rt.kernel or "?"))
    return rt.debug_port


async def _pages(port: int) -> list[dict]:
    try:
        targets = await cdp._get_json_any(port, "/json")
    except Exception as e:  # noqa: BLE001
        raise PageError("CDP 不可用: %s" % str(e)[:200]) from None
    return [t for t in targets if t.get("type") == "page" and t.get("webSocketDebuggerUrl")]


async def _page_ws(port: int, target_id: str = "") -> str:
    if target_id:
        hit = next((t for t in await _pages(port) if t.get("id") == target_id), None)
        if hit is None:
            raise PageError("页面 %s 不存在" % target_id)
        return hit["webSocketDebuggerUrl"]
    try:
        return await cdp.find_page_ws(port, timeout=8)
    except Exception as e:  # noqa: BLE001
        raise PageError("CDP 不可用: %s" % str(e)[:200]) from None


async def _run(ws: str, calls: list[tuple[str, dict]]) -> list[Any]:
    """CDP calls in order on one page connection."""
    try:
        conn = await cdp.CdpConnection(ws).connect(timeout=8)
    except Exception as e:  # noqa: BLE001
        raise PageError("连接页面失败: %s" % str(e)[:200]) from None
    try:
        return [await conn.send(method, params) for method, params in calls]
    except Exception as e:  # noqa: BLE001
        raise PageError("CDP 调用失败: %s" % str(e)[:200]) from None
    finally:
        await conn.close()


async def _eval(ws: str, expression: str) -> Any:
    (res,) = await _run(ws, [("Runtime.evaluate", {"expression": expression, "returnByValue": True,
                                                    "awaitPromise": True})])
    if res.get("exceptionDetails"):
        detail = res["exceptionDetails"]
        raise PageError("脚本异常: %s" % (detail.get("exception", {}).get("description") or detail.get("text", ""))[:300])
    return res.get("result", {}).get("value")


def _guard(fn):
    """Answer PageError as the usual {code: -1, msg} envelope."""

    @functools.wraps(fn)
    async def wrapper(*args, **kwargs):
        try:
            return await fn(*args, **kwargs)
        except PageError as e:
            return fail(str(e))

    return wrapper


@router.get("/environments/{env_id}/pages")
@_guard
async def list_pages(env_id: str):
    """Open tabs: id, url, title and the tab's own CDP ws."""
    items = [{"id": t.get("id", ""), "url": t.get("url", ""), "title": t.get("title", ""),
              "ws": t.get("webSocketDebuggerUrl", "")} for t in await _pages(_port(env_id))]
    return ok({"list": items, "total": len(items)})


class NavigateReq(BaseModel):
    url: str
    target_id: str = Field("", description="tab to navigate, empty = first tab")
    new_tab: bool = False


@router.post("/environments/{env_id}/page/navigate")
@_guard
async def navigate(env_id: str, payload: NavigateReq):
    """Open url in a tab and wait for the load event (at most 15 s)."""
    port = _port(env_id)
    if payload.new_tab:
        ws_browser = await cdp.get_browser_ws(port, timeout=4)
        (created,) = await _run(ws_browser, [("Target.createTarget", {"url": "about:blank"})])
        payload.target_id = created.get("targetId", "")
        await asyncio.sleep(0.2)
    ws = await _page_ws(port, payload.target_id)
    (nav,) = await _run(ws, [("Page.navigate", {"url": payload.url})])
    if nav.get("errorText"):
        raise PageError("打开失败: %s" % nav["errorText"])
    state = await _wait_loaded(ws)
    return ok({"target_id": payload.target_id or _target_of(ws), **state})


async def _wait_loaded(ws: str) -> dict:
    deadline = asyncio.get_running_loop().time() + NAV_WAIT_S
    while True:
        state = await _eval(ws, "({url: location.href, title: document.title, ready: document.readyState})")
        if state.get("ready") == "complete" or asyncio.get_running_loop().time() > deadline:
            return state
        await asyncio.sleep(0.25)


def _target_of(ws: str) -> str:
    return ws.rstrip("/").rsplit("/", 1)[-1]


class EvalReq(BaseModel):
    expression: str = Field(..., description="JS expression, a promise is awaited, value returned as JSON")
    target_id: str = ""


@router.post("/environments/{env_id}/page/evaluate")
@_guard
async def evaluate(env_id: str, payload: EvalReq):
    """Evaluate JS in the page main world and return its JSON value."""
    return ok({"value": await _eval(await _page_ws(_port(env_id), payload.target_id), payload.expression)})


@router.get("/environments/{env_id}/page/snapshot")
@_guard
async def snapshot(env_id: str, target_id: str = "", max_text: int = 4000):
    """url, title, visible text and interactive elements, each with a selector usable by click and type."""
    ws = await _page_ws(_port(env_id), target_id)
    return ok(await _eval(ws, page_js.snapshot(max_text)))


class ClickReq(BaseModel):
    selector: str
    target_id: str = ""


@router.post("/environments/{env_id}/page/click")
@_guard
async def click(env_id: str, payload: ClickReq):
    """Scroll the element into view and click its center with real mouse events."""
    ws = await _page_ws(_port(env_id), payload.target_id)
    box = await _eval(ws, page_js.center(payload.selector))
    if not box:
        raise PageError("找不到元素: %s" % payload.selector)
    pos = {"x": box["x"], "y": box["y"], "button": "left", "clickCount": 1}
    await _run(ws, [("Input.dispatchMouseEvent", {**pos, "type": "mouseMoved"}),
                    ("Input.dispatchMouseEvent", {**pos, "type": "mousePressed"}),
                    ("Input.dispatchMouseEvent", {**pos, "type": "mouseReleased"})])
    return ok({"clicked": payload.selector, **box})


class TypeReq(BaseModel):
    selector: str
    text: str
    clear: bool = True
    submit: bool = Field(False, description="press Enter after typing")
    target_id: str = ""


@router.post("/environments/{env_id}/page/type")
@_guard
async def type_text(env_id: str, payload: TypeReq):
    """Focus the element, optionally clear it, insert text, optionally press Enter."""
    ws = await _page_ws(_port(env_id), payload.target_id)
    if not await _eval(ws, page_js.focus(payload.selector, payload.clear)):
        raise PageError("找不到可输入的元素: %s" % payload.selector)
    calls: list[tuple[str, dict]] = [("Input.insertText", {"text": payload.text})]
    if payload.submit:
        enter = {"key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13, "text": "\r"}
        calls += [("Input.dispatchKeyEvent", {**enter, "type": "keyDown"}),
                  ("Input.dispatchKeyEvent", {**enter, "type": "keyUp"})]
    await _run(ws, calls)
    return ok({"typed": len(payload.text), "submitted": payload.submit})


@router.get("/environments/{env_id}/screenshot", responses={200: {"content": {"image/png": {}}}})
@_guard
async def screenshot(env_id: str, format: Literal["png", "jpeg", "webp"] = "png", quality: int = 80,
                     full_page: bool = False, target_id: str = "", encoding: Literal["binary", "base64"] = "binary"):
    """Screenshot of a tab, image bytes by default, {mime, data} with encoding=base64."""
    ws = await _page_ws(_port(env_id), target_id)
    params: dict[str, Any] = {"format": format}
    if format != "png":
        params["quality"] = max(1, min(quality, 100))
    if full_page:
        (metrics,) = await _run(ws, [("Page.getLayoutMetrics", {})])
        size = metrics.get("cssContentSize") or metrics.get("contentSize") or {}
        params.update(captureBeyondViewport=True, clip={"x": 0, "y": 0, "width": size.get("width", 0),
                                                         "height": size.get("height", 0), "scale": 1})
    (shot,) = await _run(ws, [("Page.captureScreenshot", params)])
    if encoding == "base64":
        return ok({"mime": MIME[format], "data": shot.get("data", "")})
    return Response(base64.b64decode(shot.get("data", "")), media_type=MIME[format])


@router.get("/environments/{env_id}/storage")
@_guard
async def export_storage(env_id: str, target_id: str = ""):
    """localStorage and sessionStorage of the tab's current origin."""
    ws = await _page_ws(_port(env_id), target_id)
    return ok(await _eval(ws, page_js.STORAGE_DUMP))


class StorageReq(BaseModel):
    local: dict[str, str] = {}
    session: dict[str, str] = {}
    clear: bool = Field(False, description="clear both storages of the origin first")
    target_id: str = ""


@router.put("/environments/{env_id}/storage")
@_guard
async def import_storage(env_id: str, payload: StorageReq):
    """Write localStorage and sessionStorage of the tab's current origin; navigate to the origin first."""
    ws = await _page_ws(_port(env_id), payload.target_id)
    data = json.dumps({"local": payload.local, "session": payload.session, "clear": payload.clear})
    return ok(await _eval(ws, page_js.storage_load(data)))
