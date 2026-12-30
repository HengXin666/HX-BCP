"""Copyable configs for agents: the hx-browser MCP server, and Playwright, Puppeteer or MCP clients on one browser.

Agent Note: .agents/notes/implemented/feature/2026-12-30-agent-page-ops.md
"""

from __future__ import annotations

import json

import lane
from fastapi import APIRouter, HTTPException, Request

from . import lane_guard
from .api_common import ok
from .browser import get_runtime
from .store import get_store

router = APIRouter(prefix="/api/v1", tags=["connect"])
KEY_ENV = "HXB_API_KEY"
KEY_PLACEHOLDER = "${%s}" % KEY_ENV
PROJECT_PLACEHOLDER = "<project>"
SERVER_NAME = "hx-browser"


def mcp_configs(base: str, project: str) -> dict:
    """MCP client configs for the hx-browser server at base, api key read from HXB_API_KEY."""
    url = base.rstrip("/") + "/mcp"
    entry = {"type": "http", "url": url, "headers": {"x-api-key": KEY_PLACEHOLDER}}
    return {
        "mcp_json": json.dumps({"mcpServers": {SERVER_NAME: entry}}, indent=2),
        "claude_code": 'claude mcp add --transport http %s %s --header "x-api-key: $%s"' % (SERVER_NAME, url, KEY_ENV),
        "codex_toml": '[mcp_servers.%s]\nurl = "%s"\nenv_http_headers = { "x-api-key" = "%s" }' % (SERVER_NAME, url, KEY_ENV),
        "note": "every tool call carries project=%s; export %s first" % (project, KEY_ENV),
    }


def env_snippets(base: str, project: str, env_id: str, cdp_http: str) -> dict:
    """Code that starts env_id (idempotent) and attaches over CDP, plus page MCP configs when cdp_http is known."""
    base = base.rstrip("/")
    head = 'H = {"x-api-key": os.environ["%s"], "X-BCP-Project": "%s"}' % (KEY_ENV, project)
    py = "\n".join([
        "import os, httpx",
        "from playwright.sync_api import sync_playwright",
        head,
        'rt = httpx.post("%s/api/v1/environments/%s/start", headers=H, timeout=180).json()["data"]["runtime"]' % (base, env_id),
        "with sync_playwright() as p:",
        '    browser = p.chromium.connect_over_cdp(rt["cdp_http"])',
        "    ctx = browser.contexts[0]",
        "    page = ctx.pages[0] if ctx.pages else ctx.new_page()",
        '    page.goto("https://example.com")',
    ])
    js_head = 'const H = {"x-api-key": process.env.%s, "X-BCP-Project": "%s"};' % (KEY_ENV, project)
    js_start = ('const rt = (await (await fetch("%s/api/v1/environments/%s/start", {method: "POST", headers: H}))'
                '.json()).data.runtime;' % (base, env_id))
    node = "\n".join([
        'import { chromium } from "playwright";', js_head, js_start,
        "const browser = await chromium.connectOverCDP(rt.cdp_http);",
        "const ctx = browser.contexts()[0];",
        "const page = ctx.pages()[0] ?? await ctx.newPage();",
        'await page.goto("https://example.com");',
    ])
    puppeteer = "\n".join([
        'import puppeteer from "puppeteer-core";', js_head, js_start,
        "const browser = await puppeteer.connect({ browserWSEndpoint: rt.cdp_ws, defaultViewport: null });",
        'const page = (await browser.pages())[0] ?? await browser.newPage();',
        'await page.goto("https://example.com");',
    ])
    out = {"playwright_python": py, "playwright_node": node, "puppeteer": puppeteer,
           "playwright_mcp_json": None, "chrome_devtools_mcp_json": None}
    if cdp_http:
        name = "playwright-" + env_id
        out["playwright_mcp_json"] = json.dumps({"mcpServers": {name: {
            "command": "npx", "args": ["@playwright/mcp@latest", "--cdp-endpoint", cdp_http]}}}, indent=2)
        out["chrome_devtools_mcp_json"] = json.dumps({"mcpServers": {"devtools-" + env_id: {
            "command": "npx", "args": ["chrome-devtools-mcp@latest", "--browserUrl", cdp_http]}}}, indent=2)
    return out


def _project() -> str:
    d = lane_guard.current()
    return d.project if d is not None and d.lane == lane.AGENT and d.project else PROJECT_PLACEHOLDER


def _base(request: Request) -> str:
    return str(request.base_url).rstrip("/")


@router.get("/connect")
async def connect(request: Request):
    """hx-browser MCP configs for Claude Code, Cursor and Codex, plus the REST and OpenAPI addresses."""
    base, project = _base(request), _project()
    return ok({"base_url": base, "openapi": base + "/openapi.json", "project": project,
               "headers": {"x-api-key": KEY_PLACEHOLDER, lane.HEADER_PROJECT: project},
               "mcp": mcp_configs(base, project)})


@router.get("/environments/{env_id}/connect")
async def connect_env(request: Request, env_id: str):
    """CDP endpoints of a running browser and copyable Playwright, Puppeteer and page MCP configs."""
    env = get_store().get_env(env_id)
    if env is None:
        raise HTTPException(404, "环境不存在")
    rt = get_runtime(env_id)
    if rt is not None:
        from .api_env_ops import fill_cdp_ws

        rt = await fill_cdp_ws(rt)
    cdp_http = rt.cdp_http if rt else ""
    project = env.project if env.lane == lane.AGENT and env.project else _project()
    return ok({"running": rt is not None, "cdp_http": cdp_http, "cdp_ws": rt.cdp_ws if rt else "",
               "cdp_port": rt.debug_port if rt else 0,
               "snippets": env_snippets(_base(request), project, env_id, cdp_http)})
