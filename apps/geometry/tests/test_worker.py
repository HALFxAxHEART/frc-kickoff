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


# ---------------------------------------------------------------- review fixes (phase 1 review)

def valid_report_json() -> str:
    from cnc_geometry.responses import unreadable

    # any valid AnalyzeResponse will do: an 'unreadable' one is the simplest to build without CAD
    import time

    return unreadable(None, "x.step", "stub answer", time.monotonic()).model_dump_json()


@pytest.mark.skipif(os.geteuid() == 0, reason="root can write anywhere")
def test_unclaimable_request_does_not_jam_the_queue(queue: Path) -> None:
    bad = submit(queue, b"x", created=datetime(2026, 1, 1, tzinfo=timezone.utc))
    good = submit(queue, b"y", created=datetime(2026, 6, 1, tzinfo=timezone.utc))
    os.chmod(bad, 0o555)  # the worker cannot rename inside it
    try:
        w = W.Worker(queue, timeout_s=30, child_cmd=stub("import sys; open(sys.argv[3], 'w').write(" + repr(valid_report_json()) + ")"))
        calls = 0
        while not (good / "response.json").exists() and calls < 5:
            w.process_one()
            calls += 1
        assert (good / "response.json").exists(), "the request behind the unclaimable one was never answered"
        assert calls <= 3
        assert w.process_one() is False  # the bad dir is skipped, nothing else is pending: no spinning
        assert str(bad.name) in w.skip_until
    finally:
        os.chmod(bad, 0o755)


def test_report_survives_a_render_crash(queue: Path) -> None:
    d = submit(queue, b"x")
    code = "import sys, os; open(sys.argv[3], 'w').write(" + repr(valid_report_json()) + "); os.abort()"
    W.Worker(queue, timeout_s=30, child_cmd=stub(code)).process_one()
    r = response(d).report
    assert r.error == "stub answer"  # the saved report, not the 'crashed' message


def test_report_survives_a_render_hang(queue: Path) -> None:
    d = submit(queue, b"x")
    code = "import sys, time; open(sys.argv[3], 'w').write(" + repr(valid_report_json()) + "); time.sleep(60)"
    W.Worker(queue, timeout_s=2, child_cmd=stub(code)).process_one()
    assert response(d).report.error == "stub answer"


def test_big_plate_report_survives_when_the_render_runs_out_of_memory(queue: Path, tmp_path: Path) -> None:
    """600 holes: analysis fits in ~870 MB of address space, the render needs ~1.2 GB. With a 950 MB limit the
    child dies while rendering, and the student must still get the report."""
    import cadquery as cq

    pts = [((0.45 + 0.9 * (i % 52)) * 25.4, (0.45 + 0.9 * (i // 52)) * 25.4) for i in range(600)]
    plate = cq.Workplane("XY").rect(48 * 25.4, 24 * 25.4, centered=False).pushPoints(pts).circle(0.1 * 25.4).extrude(0.125 * 25.4)
    step = tmp_path / "holes600.step"
    cq.exporters.export(plate, str(step))
    d = submit(queue, step.read_bytes())
    W.Worker(queue, timeout_s=120, max_mem_mb=950).process_one()
    r = response(d)
    assert r.report.status == "ok" and r.report.kind == "plate" and r.report.plate is not None
    assert len(r.report.plate.features.holes) == 600


def test_child_stderr_is_not_buffered_in_the_parent(queue: Path) -> None:
    import resource

    d = submit(queue, b"x")
    code = "import sys; sys.stderr.write('x' * (200 * 1024 * 1024)); sys.exit(3)"
    before = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    W.Worker(queue, timeout_s=60, child_cmd=stub(code)).process_one()
    grown_mb = (resource.getrusage(resource.RUSAGE_SELF).ru_maxrss - before) / 1024
    assert response(d).report.status == "unreadable"
    assert grown_mb < 100


def test_watchdog_and_health_see_a_stuck_loop(queue: Path) -> None:
    import time

    w = W.Worker(queue, timeout_s=10)
    assert w.loop_is_stuck() is False
    w.last_loop_at = time.monotonic() - (w.watchdog_limit() + 5)
    assert w.loop_is_stuck() is True
    w.write_heartbeat()
    hb = json.loads((queue / ".heartbeat.json").read_text())
    assert hb["loopAgeS"] > hb["maxLoopAgeS"]
    from cnc_geometry import healthcheck

    os.environ["GEOMETRY_QUEUE_DIR"] = str(queue)
    try:
        assert healthcheck.main() == 1
        w.last_loop_at = time.monotonic()
        w.write_heartbeat()
        assert healthcheck.main() == 0
    finally:
        del os.environ["GEOMETRY_QUEUE_DIR"]


def test_watchdog_exits_the_process_non_zero(tmp_path: Path) -> None:
    """A real worker whose main loop is stuck must exit with status 1 so `restart: unless-stopped` fires."""
    import subprocess

    q = tmp_path / "q"
    q.mkdir()
    code = (
        "import sys, time, threading\n"
        "sys.path.insert(0, '.')\n"
        "from pathlib import Path\n"
        "from cnc_geometry import worker as W\n"
        "W.HEARTBEAT_EVERY = 0.2; W.WATCHDOG_SLACK_S = 0.5\n"
        "w = W.Worker(Path(sys.argv[1]), timeout_s=0.5)\n"
        "threading.Thread(target=w._heartbeat_loop, daemon=True).start()\n"
        "time.sleep(30)\n"  # the 'main loop' never stamps last_loop_at again
    )
    root = Path(__file__).resolve().parents[1]
    p = subprocess.run([sys.executable, "-c", code, str(q)], cwd=root, capture_output=True, timeout=25)
    assert p.returncode == 1


def test_recover_removes_leftover_input_when_already_answered(queue: Path) -> None:
    d = submit(queue, b"x")
    os.rename(d / "request.json", d / "processing.json")
    (d / "response.json").write_text(valid_report_json())
    W.Worker(queue).recover()
    assert not (d / "input.step").exists() and not (d / "processing.json").exists() and (d / "response.json").exists()
