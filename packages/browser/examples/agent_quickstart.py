"""Minimal agent flow on hxb serve: create a browser, start it, attach Playwright over CDP, open a page, stop.

Env: HXB_URL (default http://127.0.0.1:8325), HXB_API_KEY, HXB_PROJECT (default quickstart).
Run: uv run python examples/agent_quickstart.py [--url https://example.com] [--kernel chromium] [--keep]
"""

from __future__ import annotations

import argparse
import os
import sys

import httpx
from playwright.sync_api import sync_playwright


def call(client: httpx.Client, method: str, path: str, **kw):
    """One REST call, exits on a failed envelope."""
    r = client.request(method, "/api/v1" + path, **kw)
    body = r.json()
    if r.status_code >= 400 or body.get("code") != 0:
        sys.exit("%s %s -> HTTP %d %s" % (method, path, r.status_code, body))
    return body["data"]


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--url", default="https://example.com")
    p.add_argument("--kernel", default="", help="cloak, chromium, chrome ... empty = server default")
    p.add_argument("--keep", action="store_true", help="leave the browser in place instead of moving it to the trash")
    args = p.parse_args()
    headers = {"x-api-key": os.environ["HXB_API_KEY"], "X-BCP-Project": os.environ.get("HXB_PROJECT", "quickstart")}
    base = os.environ.get("HXB_URL", "http://127.0.0.1:8325")
    with httpx.Client(base_url=base, headers=headers, timeout=180, trust_env=False) as client:
        body = {"name": "quickstart", "tags": ["example"]}
        if args.kernel:
            body["fingerprint"] = {"kernel": args.kernel}
        env_id = call(client, "POST", "/environments", json=body)["id"]
        print("created", env_id)
        rt = call(client, "POST", "/environments/%s/start" % env_id)["runtime"]
        print("cdp_http", rt["cdp_http"], "cdp_ws", rt["cdp_ws"])
        with sync_playwright() as pw:
            browser = pw.chromium.connect_over_cdp(rt["cdp_http"])
            ctx = browser.contexts[0]
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.goto(args.url)
            print("playwright title:", page.title())
            browser.close()  # drops the CDP connection only, the browser keeps running
        snap = call(client, "GET", "/environments/%s/page/snapshot" % env_id, params={"max_text": 200})
        print("snapshot:", snap["url"], len(snap["elements"]), "elements")
        shot = client.get("/api/v1/environments/%s/screenshot" % env_id)
        print("screenshot:", shot.headers.get("content-type"), len(shot.content), "bytes")
        print("stop:", call(client, "POST", "/environments/%s/stop" % env_id))
        if not args.keep:
            call(client, "DELETE", "/environments/%s" % env_id)
            print("moved to trash", env_id)
    return 0


if __name__ == "__main__":
    sys.exit(main())
