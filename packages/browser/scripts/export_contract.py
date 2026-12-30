"""Write or check the committed API contract: docs/reference/openapi.json and docs/reference/mcp-tools.json.

Usage: uv run python scripts/export_contract.py [--check]
Agent Note: .agents/notes/implemented/feature/2026-12-30-agent-page-ops.md
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT.parents[1] / "docs" / "reference"


def render() -> dict[str, str]:
    """Contract files by name, generated from the app itself on an empty data dir."""
    sys.path.insert(0, str(ROOT / "src"))

    def dump(obj) -> str:
        return json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + "\n"

    with tempfile.TemporaryDirectory(prefix="hxb-contract-") as data:
        os.environ["HX_BROWSER_DATA_DIR"] = data
        from hx_browser import api, mcp_tools

        return {"openapi.json": dump(api.create_app().openapi()), "mcp-tools.json": dump(mcp_tools.tool_list())}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--check", action="store_true", help="exit 1 with a diff when the committed files drift")
    args = p.parse_args(argv)
    drift = 0
    for name, text in render().items():
        path = DOCS / name
        old = path.read_text("utf-8") if path.exists() else ""
        if old == text:
            continue
        if args.check:
            drift += 1
            sys.stdout.writelines(difflib.unified_diff(old.splitlines(True), text.splitlines(True), "committed/" + name,
                                                       "generated/" + name, n=2))
        else:
            path.write_text(text, "utf-8")
            print("wrote", path.relative_to(ROOT.parents[1]))
    if drift:
        print("\ncontract drift: run uv run python scripts/export_contract.py in packages/browser and commit", file=sys.stderr)
    return 1 if drift else 0


if __name__ == "__main__":
    sys.exit(main())
