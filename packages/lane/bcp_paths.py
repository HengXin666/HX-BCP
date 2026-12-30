"""Where HX-BCP keeps files on disk, by XDG kind, the single place these paths are decided.

Agent Note: .agents/notes/implemented/architecture/2026-12-31-xdg-paths.md
"""

from __future__ import annotations

import filecmp
import logging
import os
import shutil
import tempfile
from pathlib import Path

APP = "hx-bcp"
LEGACY_DIR = ".bcp"
log = logging.getLogger("bcp_paths")


def _xdg(var: str, fallback: str) -> Path:
    raw = os.environ.get(var, "").strip()
    base = Path(raw) if raw and os.path.isabs(raw) else Path.home() / fallback
    return base / APP


def config_dir() -> Path:
    """Config and secrets, $XDG_CONFIG_HOME/hx-bcp, default ~/.config/hx-bcp."""
    return _xdg("XDG_CONFIG_HOME", ".config")


def data_dir() -> Path:
    """Persistent data, $XDG_DATA_HOME/hx-bcp, default ~/.local/share/hx-bcp."""
    return _xdg("XDG_DATA_HOME", ".local/share")


def state_dir() -> Path:
    """Logs and history, $XDG_STATE_HOME/hx-bcp, default ~/.local/state/hx-bcp."""
    return _xdg("XDG_STATE_HOME", ".local/state")


def cache_dir() -> Path:
    """Rebuildable cache, $XDG_CACHE_HOME/hx-bcp, default ~/.cache/hx-bcp."""
    return _xdg("XDG_CACHE_HOME", ".cache")


def runtime_dir() -> Path:
    """Sockets, pids and locks, $XDG_RUNTIME_DIR/hx-bcp, falls back to a per uid dir under the temp dir."""
    raw = os.environ.get("XDG_RUNTIME_DIR", "").strip()
    base = Path(raw) if raw and os.path.isabs(raw) else Path(tempfile.gettempdir()) / ("runtime-%d" % os.getuid())
    return base / APP


def ensure_private(path: Path) -> Path:
    """Create a directory with mode 0700 and its parents, tighten it if it exists, return it."""
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    path.chmod(0o700)
    return path


def migrate_legacy(home: Path | None = None) -> list[str]:
    """Move entries of the old ~/.bcp into config_dir() then remove ~/.bcp, return what moved.

    Modes are kept. An entry already present at the new place is never overwritten, a differing
    old copy lands next to it as <name>.old, an identical one is dropped. Safe to run on every start.
    """
    old = (home or Path.home()) / LEGACY_DIR
    if not old.is_dir() or old.is_symlink():
        return []
    new = ensure_private(config_dir())
    moved = []
    for src in sorted(old.iterdir()):
        dst = new / src.name
        if dst.exists() or dst.is_symlink():
            if src.is_file() and dst.is_file() and filecmp.cmp(src, dst, shallow=False):
                src.unlink()
                continue
            dst = new / (src.name + ".old")
            if dst.exists() or dst.is_symlink():
                log.warning("keep %s, %s and %s.old both exist", src, new / src.name, src.name)
                continue
        shutil.move(str(src), str(dst))
        moved.append(src.name)
    try:
        old.rmdir()
    except OSError:
        log.warning("%s not empty, left in place", old)
    if moved:
        log.info("migrated %s from %s to %s", ", ".join(moved), old, new)
    return moved
