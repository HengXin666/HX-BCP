"""Default hxcp store lives under XDG data, the old ~/loli_data/hxcp is moved there, HOME root gets nothing new."""

import os
import subprocess
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"


def _default_store(home: Path, **extra: str) -> str:
    env = {k: v for k, v in os.environ.items() if not k.startswith("XDG_") and k != "HXCP_CACHE"}
    env.update(HOME=str(home), PYTHONPATH=str(SRC), **extra)
    code = "from hxcp import paths; print(paths.store_dir(''))"
    out = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, check=True)
    return out.stdout.strip()


def test_default_store_is_xdg_data(tmp_path):
    home = tmp_path / "home"
    home.mkdir()
    got = _default_store(home)
    assert got == str(home / ".local" / "share" / "hx-bcp" / "hxcp")
    assert os.listdir(home) in ([], [".local"])


def test_xdg_data_home_is_respected(tmp_path):
    home = tmp_path / "home"
    home.mkdir()
    got = _default_store(home, XDG_DATA_HOME=str(tmp_path / "data"))
    assert got == str(tmp_path / "data" / "hx-bcp" / "hxcp")
    assert os.listdir(home) == []


def test_legacy_store_is_moved(tmp_path):
    home = tmp_path / "home"
    old = home / "loli_data" / "hxcp"
    old.mkdir(parents=True)
    (old / "index.sqlite3").write_text("db")
    got = Path(_default_store(home))
    assert (got / "index.sqlite3").read_text() == "db"
    assert not (home / "loli_data").exists()


def test_explicit_dir_leaves_legacy_alone(tmp_path):
    home = tmp_path / "home"
    old = home / "loli_data" / "hxcp"
    old.mkdir(parents=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith("XDG_")}
    env.update(HOME=str(home), PYTHONPATH=str(SRC))
    code = "from hxcp import paths; print(paths.store_dir('/elsewhere'))"
    out = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "/elsewhere" and old.is_dir()
