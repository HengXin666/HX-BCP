"""HX-WebX proof of the human lane: the header must equal the local webx secret, never with an api key."""

import lane


def test_webx_header_admits_human_with_audit(tmp_path):
    file = tmp_path / "webx.secret"
    secret = lane.issue_webx_secret(file)
    d = lane.decide("human", webx=secret, webx_path=file, path=tmp_path / "none.token")
    assert d.ok is True and d.audit["by"] == "webx"
    assert oct(file.stat().st_mode & 0o777) == "0o600"


def test_wrong_or_missing_webx_secret_is_refused(tmp_path):
    file = tmp_path / "webx.secret"
    lane.issue_webx_secret(file)
    none = tmp_path / "none.token"
    assert lane.decide("human", webx="forged", webx_path=file, path=none).code == "human_token_required"
    assert lane.decide("human", webx="", webx_path=file, path=none).code == "human_token_required"
    assert lane.decide("human", webx="x", webx_path=tmp_path / "missing", path=none).ok is False


def test_webx_header_never_lifts_an_api_key(tmp_path):
    file = tmp_path / "webx.secret"
    secret = lane.issue_webx_secret(file)
    d = lane.decide("human", webx=secret, webx_path=file, agent_credential=True)
    assert d.ok is False and d.code == "lane_forbidden"


def test_webx_header_does_not_switch_lane(tmp_path):
    file = tmp_path / "webx.secret"
    secret = lane.issue_webx_secret(file)
    d = lane.decide("", webx=secret, webx_path=file)
    assert d.ok is False and d.code == "project_required"


def test_cli_issue_does_not_print_secret(tmp_path, capsys):
    file = tmp_path / "webx.secret"
    assert lane.main(["--path", str(file), "webx-issue"]) == 0
    assert file.read_text().strip() not in capsys.readouterr().out
