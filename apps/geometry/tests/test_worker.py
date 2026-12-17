"""The file-queue worker against a temp dir: happy path, bad file, oversize, timeout, crash, recovery, heartbeat."""
from __future__ import annotations

import json
import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest

from cnc_geometry import worker as W
from cnc_geometry.report import AnalyzeResponse


def submit(queue: Path, data: bytes, filename: str = "part.step", created: datetime | None = None) -> Path:
    rid = str(uuid.uuid4())
    d = queue / rid
    d.mkdir()
    (d / "input.step").write_bytes(data)
    body = {"requestId": rid, "filename": filename, "createdAt": (created or datetime.now(timezone.utc)).isoformat()}
    (d / "request.json.tmp").write_text(json.dumps(body))
    os.rename(d / "request.json.tmp", d / "request.json")
    return d


def response(d: Path) -> AnalyzeResponse:
    return AnalyzeResponse.model_validate_json((d / "response.json").read_text())


@pytest.fixture()
def queue(tmp_path: Path) -> Path:
    q = tmp_path / "queue"
    q.mkdir()
    return q


def test_happy_path(queue: Path, made: Path) -> None:
    d = submit(queue, (made / "selftest-plate.step").read_bytes(), "my plate.step")
    w = W.Worker(queue, timeout_s=60)
    assert w.process_one() is True
    r = response(d)
    assert r.report.status == "ok" and r.report.kind == "plate" and r.report.source.filename == "my plate.step"
    assert r.renders.iso and r.renders.top
    assert not (d / "input.step").exists() and not (d / "processing.json").exists() and not (d / "request.json").exists()
    assert w.process_one() is False


def test_unreadable_file(queue: Path) -> None:
    d = submit(queue, b"not a step file at all")
    W.Worker(queue, timeout_s=60).process_one()
    r = response(d).report
    assert r.status == "unreadable" and r.kind == "unknown" and r.error


def test_oversize_file(queue: Path) -> None:
    d = submit(queue, b"")
    with open(d / "input.step", "wb") as f:
        f.truncate(W.MAX_INPUT_BYTES + 1)  # sparse: 50 MB + 1 byte
    W.Worker(queue, timeout_s=60).process_one()
    r = response(d).report
    assert r.status == "unreadable" and "50 MB" in (r.error or "")


def stub(code: str):
    def cmd(src: Path, filename: str, out: Path):
        return [sys.executable, "-c", code, str(src), filename, str(out)]

    return cmd


def test_timeout_kills_the_child(queue: Path) -> None:
    d = submit(queue, b"x")
    w = W.Worker(queue, timeout_s=1, child_cmd=stub("import time; time.sleep(60)"))
    import time

    t = time.monotonic()
    w.process_one()
    assert time.monotonic() - t < 10
    r = response(d).report
    assert r.status == "unreadable" and "too long" in (r.error or "")


def test_child_crash_gives_an_answer(queue: Path) -> None:
    d = submit(queue, b"x")
    W.Worker(queue, timeout_s=30, child_cmd=stub("import os; os.abort()")).process_one()
    r = response(d).report
    assert r.status == "unreadable" and "crashed" in (r.error or "")


def test_memory_limit(queue: Path) -> None:
    d = submit(queue, b"x")
    w = W.Worker(queue, timeout_s=30, max_mem_mb=300, child_cmd=stub("x = bytearray(900 * 1024 * 1024); open('/tmp/never-written', 'w')"))
    w.process_one()
    assert response(d).report.status == "unreadable"


def test_recovers_unfinished_request_after_a_crash(queue: Path) -> None:
    d = submit(queue, b"x", "left-over.step")
    os.rename(d / "request.json", d / "processing.json")  # the worker died after claiming
    # processing.json still holds the request body
    w = W.Worker(queue)
    w.recover()
    r = response(d).report
    assert r.status == "unreadable" and "restarted" in (r.error or "") and r.source.filename == "left-over.step"
    assert not (d / "processing.json").exists() and not (d / "input.step").exists()


def test_oldest_first_and_only_uuid_dirs(queue: Path, made: Path) -> None:
    old = submit(queue, b"a", created=datetime(2026, 1, 1, tzinfo=timezone.utc))
    new = submit(queue, b"b", created=datetime(2026, 6, 1, tzinfo=timezone.utc))
    (queue / "not-a-uuid").mkdir()
    (queue / "not-a-uuid" / "request.json").write_text("{}")
    (queue / "link").symlink_to(old)
    w = W.Worker(queue, timeout_s=30)
    w.process_one()
    assert (old / "response.json").exists() and not (new / "response.json").exists()
    assert not (queue / "not-a-uuid" / "response.json").exists()


def test_symlinked_input_is_not_followed(queue: Path, tmp_path: Path) -> None:
    secret = tmp_path / "secret.txt"
    secret.write_text("secret")
    d = submit(queue, b"x")
    os.unlink(d / "input.step")
    os.symlink(secret, d / "input.step")
    W.Worker(queue, timeout_s=30).process_one()
    assert response(d).report.status == "unreadable"
    assert secret.read_text() == "secret"


def test_heartbeat(queue: Path) -> None:
    w = W.Worker(queue)
    submit(queue, b"x")
    w.write_heartbeat()
    hb = json.loads((queue / ".heartbeat.json").read_text())
    assert hb["busy"] is False and hb["queued"] == 1 and hb["analyzerVersion"].startswith("0.1.0+")
    assert abs(datetime.fromisoformat(hb["at"]).timestamp() - datetime.now(timezone.utc).timestamp()) < 5


def test_stale_directories_are_swept(queue: Path) -> None:
    d = submit(queue, b"x")
    old = datetime.now().timestamp() - 2 * 3600
    os.utime(d, (old, old))
    fresh = submit(queue, b"y")
    W.Worker(queue).sweep_stale()
    assert not d.exists() and fresh.exists()
