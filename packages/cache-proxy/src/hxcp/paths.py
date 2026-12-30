"""Default hxcp store, $XDG_DATA_HOME/hx-bcp/hxcp, kept here so hxcp stays usable without the other packages.

Agent Note: .agents/notes/implemented/architecture/2026-12-31-xdg-paths.md
"""
from __future__ import annotations

import logging
import os
import shutil
from pathlib import Path

LEGACY = ("loli_data", "hxcp")
log = logging.getLogger("hxcp.paths")


def default_dir() -> Path:
    """$XDG_DATA_HOME/hx-bcp/hxcp, default ~/.local/share/hx-bcp/hxcp."""
    raw = os.environ.get("XDG_DATA_HOME", "").strip()
    base = Path(raw) if raw and os.path.isabs(raw) else Path.home() / ".local" / "share"
    return base / "hx-bcp" / "hxcp"


def store_dir(given: str | None = None) -> str:
    """The store to use, given wins, else default_dir() after moving the old ~/loli_data/hxcp there once."""
    if given:
        return given
    new = default_dir()
    old = Path.home().joinpath(*LEGACY)
    if old.is_dir() and not old.is_symlink():
        if new.exists():
            log.warning("hxcp: %s and %s both exist, left the old one in place", old, new)
        else:
            new.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(old), str(new))
            log.warning("hxcp: migrated store %s to %s", old, new)
            try:
                old.parent.rmdir()
            except OSError:
                pass
    return str(new)
