"""Where bcp-lane puts its files: XDG config dir only, nothing new in the HOME root, old ~/.bcp moved over."""

import os
import subprocess
import sys
from pathlib import Path

LANE_DIR = Path(__file__).resolve().parent.parent


def _run(home: Path, *args: str, **extra: str) -> subprocess.CompletedProcess:
    env = {k: v for k, v in os.environ.items() if not k.startswith("XDG_")}
    env.update(HOME=str(home), PYTHONPATH=str(LANE_DIR), **extra)
    code = "import sys, lane; raise SystemExit(lane.main(sys.argv[1:]))"
    return subprocess.run([sys.executable, "-c", code, *args], env=env, capture_output=True, text=True, check=False)


def _mode(p: Path) -> str:
    return oct(p.stat().st_mode & 0o777)


def test_issue_writes_under_xdg_config_only(tmp_path):
    home = tmp_path / "home"
    home.mkdir()
    assert _run(home, "issue").returncode == 0
    assert _run(home, "webx-issue").returncode == 0
    assert sorted(os.listdir(home)) == [".config"]
    cfg = home / ".config" / "hx-bcp"
    assert _mode(cfg) == "0o700"
    assert _mode(cfg / "human.token") == "0o600" and _mode(cfg / "webx.secret") == "0o600"


def test_xdg_config_home_is_respected(tmp_path):
    home, cfg = tmp_path / "home", tmp_path / "cfg"
    home.mkdir()
    assert _run(home, "issue", XDG_CONFIG_HOME=str(cfg)).returncode == 0
    assert os.listdir(home) == []
    assert (cfg / "hx-bcp" / "human.token").is_file()


def test_legacy_dir_is_moved_and_removed(tmp_path):
    home = tmp_path / "home"
    old = home / ".bcp"
    (old / "extra").mkdir(parents=True)
    (old / "human.token").write_text("old-token\n")
    (old / "human.token").chmod(0o600)
    (old / "webx.secret").write_text("old-webx\n")
    (old / "webx.secret").chmod(0o640)
    (old / "extra" / "x").write_text("x")
    run = _run(home, "check")
    assert run.returncode == 0 and "migrated" in run.stderr
    cfg = home / ".config" / "hx-bcp"
    assert not old.exists()
    assert (cfg / "human.token").read_text() == "old-token\n" and _mode(cfg / "human.token") == "0o600"
    assert _mode(cfg / "webx.secret") == "0o640"
    assert (cfg / "extra" / "x").read_text() == "x"
    again = _run(home, "check")
    assert again.returncode == 0 and "migrated" not in again.stderr


def test_legacy_never_overwrites_new_files(tmp_path):
    home = tmp_path / "home"
    cfg = home / ".config" / "hx-bcp"
    cfg.mkdir(parents=True)
    (cfg / "human.token").write_text("new-token\n")
    old = home / ".bcp"
    old.mkdir()
    (old / "human.token").write_text("old-token\n")
    (old / "same").write_text("s")
    (cfg / "same").write_text("s")
    assert _run(home, "check").returncode == 0
    assert (cfg / "human.token").read_text() == "new-token\n"
    assert (cfg / "human.token.old").read_text() == "old-token\n"
    assert not (cfg / "same.old").exists()
    assert not old.exists()
