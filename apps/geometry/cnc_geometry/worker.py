"""File-queue worker. The kickoff server and this worker share one directory (GEOMETRY_QUEUE_DIR):

  <dir>/<uuid>/input.step          written by the server
  <dir>/<uuid>/request.json        written (atomically) last: the worker only looks at this
  <dir>/<uuid>/processing.json     the worker's claim (renamed from request.json)
  <dir>/<uuid>/response.json       the AnalyzeResponse (written atomically)
  <dir>/.heartbeat.json            {"at", "analyzerVersion", "busy", "queued"} every 5 s

No network, no HTTP. Each analysis runs in a child process with a wall-clock timeout and an address-space limit.
The parent process never imports the CAD kernel, so a crashing STEP can only take the child down.
"""
from __future__ import annotations

import json
import os
import re
import resource
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Sequence

from . import analyzer_version
from .build_request import parse_build_request
from .report import AnalyzeResponse
from .responses import unreadable

MAX_INPUT_BYTES = 50 * 1024 * 1024
MAX_REQUEST_JSON = 64 * 1024
MAX_BUILD_JSON = 16 * 1024 * 1024
MAX_OUTPUT_BYTES = 100 * 1024 * 1024
OUTPUT_FILES = ("output.step", "output.dxf")
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
STALE_SECONDS = 3600
STALE_SWEEP_EVERY = 600
HEARTBEAT_EVERY = 5.0
CLAIM_BACKOFF_S = 60.0  # how long a request we cannot claim is left alone
WATCHDOG_SLACK_S = 60.0  # main loop silent for timeout + this long = stuck: exit so the restart policy fires
STDERR_TAIL = 2048
POLL = 0.5

MSG_TIMEOUT = "Analysing this file took too long and was stopped. It may be too complex, so try simplifying the part."
MSG_CRASH = "The analyzer ran out of memory or crashed while reading this file. It may be damaged or too complex."
MSG_RESTART = "The analyzer restarted while reading this file, please try again."
MSG_TOO_BIG = "This file is larger than the 50 MB limit."
MSG_UNCLAIMABLE = "The analyzer could not take this request (the request folder is not writable by it). Please try again."
MSG_BAD_REQUEST = "The analysis request was not valid, please upload the file again."
MSG_BUILD_BAD = "The lightening request was not valid"  # + " (reason)."
MSG_BUILD_NO_INPUT = "The original part could not be read again, so it can't be lightened. Please open the part and try again."
MSG_BUILD_TIMEOUT = "Building the lightened part took too long and was stopped. Try fewer or simpler cuts."
MSG_BUILD_CRASH = "The geometry builder ran out of memory or crashed while building this part. Try fewer or simpler cuts."
MSG_BUILD_RESTART = "The analyzer restarted while building this part, please try again."
MSG_BUILD_PUBLISH = "The lightened part was built but its files could not be saved. Please try again."


def log(msg: str) -> None:
    print(f"[geometry-worker] {msg}", flush=True)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def atomic_write(path: Path, data: str, mode: int = 0o644) -> None:
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "w") as f:
        f.write(data)
    os.chmod(tmp, mode)
    os.rename(tmp, path)


def safe_name(name: object) -> str:
    """A display name only: never used as a path."""
    s = name if isinstance(name, str) else "part.step"
    s = re.sub(r"[\x00-\x1f\x7f/\\]", "_", s).strip() or "part.step"
    return s[:200]


def is_real_dir(p: Path) -> bool:
    try:
        return stat.S_ISDIR(os.lstat(p).st_mode)
    except OSError:
        return False


def is_real_file(p: Path) -> bool:
    try:
        return stat.S_ISREG(os.lstat(p).st_mode)
    except OSError:
        return False


class Worker:
    def __init__(
        self,
        queue_dir: Path,
        timeout_s: float | None = None,
        max_mem_mb: int | None = None,
        child_cmd: Callable[[Path, str, Path], Sequence[str]] | None = None,
        build_cmd: Callable[[Path, Path | None, str, Path, Path], Sequence[str]] | None = None,
    ) -> None:
        self.dir = Path(queue_dir)
        self.timeout_s = float(os.environ.get("ANALYZE_TIMEOUT_S", "120")) if timeout_s is None else timeout_s
        self.max_mem_mb = int(os.environ.get("ANALYZE_MAX_MEM_MB", "1400")) if max_mem_mb is None else max_mem_mb
        self.child_cmd = child_cmd or self._default_child_cmd
        self.build_cmd = build_cmd or self._default_build_cmd
        self.version = analyzer_version()
        self.busy = False
        self.stop = threading.Event()
        self._last_sweep = 0.0
        self.last_loop_at = time.monotonic()
        self.skip_until: dict[str, float] = {}  # request dir name -> monotonic time before which we leave it alone

    # ------------------------------------------------------------ plumbing
    @staticmethod
    def _default_child_cmd(src: Path, filename: str, out: Path) -> Sequence[str]:
        return [sys.executable, "-m", "cnc_geometry.child", str(src), filename, str(out)]

    @staticmethod
    def _default_build_cmd(build_json: Path, input_step: Path | None, filename: str, outdir: Path, out: Path) -> Sequence[str]:
        return [sys.executable, "-m", "cnc_geometry.build_child", str(build_json), str(input_step) if input_step else "-", filename, str(outdir), str(out)]

    def request_dirs(self) -> list[Path]:
        out: list[Path] = []
        try:
            names = os.listdir(self.dir)
        except OSError as e:
            log(f"cannot list {self.dir}: {e}")
            return out
        for n in names:
            if UUID_RE.match(n):
                p = self.dir / n
                if is_real_dir(p):
                    out.append(p)
        return out

    def pending(self) -> list[tuple[float, Path]]:
        found: list[tuple[float, Path]] = []
        now = time.monotonic()
        for d in self.request_dirs():
            if self.skip_until.get(d.name, 0) > now:
                continue
            req = d / "request.json"
            if not is_real_file(req):
                continue
            created = None
            try:
                if os.lstat(req).st_size <= MAX_REQUEST_JSON:
                    data = json.loads(req.read_text())
                    created = datetime.fromisoformat(str(data["createdAt"]).replace("Z", "+00:00")).timestamp()
            except (OSError, ValueError, KeyError, TypeError):
                created = None
            if created is None:
                try:
                    created = os.lstat(req).st_mtime
                except OSError:
                    continue
            found.append((created, d))
        found.sort(key=lambda t: (t[0], t[1].name))
        return found

    def write_heartbeat(self) -> None:
        try:
            atomic_write(
                self.dir / ".heartbeat.json",
                json.dumps(
                    {
                        "at": now_iso(),
                        "analyzerVersion": self.version,
                        "busy": self.busy,
                        "queued": len(self.pending()),
                        "loopAgeS": round(time.monotonic() - self.last_loop_at, 1),
                        "maxLoopAgeS": self.watchdog_limit(),
                    }
                ),
            )
        except OSError as e:
            log(f"heartbeat write failed: {e}")

    def watchdog_limit(self) -> float:
        return self.timeout_s + WATCHDOG_SLACK_S

    def loop_is_stuck(self) -> bool:
        return time.monotonic() - self.last_loop_at > self.watchdog_limit()

    def _heartbeat_loop(self) -> None:
        while not self.stop.is_set():
            if self.loop_is_stuck():
                # Docker's restart policy only acts when the process exits, so exit non-zero.
                log(f"main loop silent for more than {self.watchdog_limit():.0f}s: exiting so the container restarts")
                os._exit(1)
            self.write_heartbeat()
            self.stop.wait(HEARTBEAT_EVERY)

    # ------------------------------------------------------------ startup / cleanup
    def recover(self) -> None:
        """Answer anything left half-done by a crash."""
        for d in self.request_dirs():
            proc = d / "processing.json"
            if is_real_file(proc) and is_real_file(d / "response.json"):
                self._cleanup_job(d)  # answered, then died before cleaning up
            elif is_real_file(proc):
                name = self._filename_from(proc)
                msg = MSG_BUILD_RESTART if self._op_from(proc) == "build" else MSG_RESTART
                log(f"{d.name}: found unfinished request after restart, answering it")
                self._remove_outputs(d)  # an unanswered build leaves no files behind
                self._respond(d, unreadable(None, name, msg, time.monotonic(), self.version))
                self._cleanup_job(d)

    def sweep_stale(self) -> None:
        cutoff = time.time() - STALE_SECONDS
        for d in self.request_dirs():
            try:
                if os.lstat(d).st_mtime < cutoff:
                    shutil.rmtree(d, ignore_errors=False)
                    log(f"{d.name}: removed stale request directory")
            except OSError as e:
                log(f"{d.name}: could not remove stale directory: {e}")
        self._last_sweep = time.monotonic()

    @staticmethod
    def _filename_from(p: Path) -> str:
        try:
            if os.lstat(p).st_size <= MAX_REQUEST_JSON:
                return safe_name(json.loads(p.read_text()).get("filename"))
        except (OSError, ValueError, AttributeError):
            pass
        return "part.step"

    @staticmethod
    def _op_from(p: Path) -> str:
        """"build" or "analyze" (the default, so requests from servers that predate the op keep working)."""
        try:
            if os.lstat(p).st_size <= MAX_REQUEST_JSON:
                op = json.loads(p.read_text()).get("op")
                return "build" if op == "build" else "analyze"
        except (OSError, ValueError, AttributeError):
            pass
        return "analyze"

    def _remove_outputs(self, d: Path) -> None:
        for n in (*OUTPUT_FILES, *(f + ".tmp" for f in OUTPUT_FILES)):
            try:
                os.unlink(d / n)
            except FileNotFoundError:
                pass
            except OSError as e:
                log(f"{d.name}: could not delete {n}: {e}")

    # ------------------------------------------------------------ one job
    def _respond(self, d: Path, resp: AnalyzeResponse) -> None:
        atomic_write(d / "response.json", resp.model_dump_json())

    def _cleanup_job(self, d: Path) -> None:
        for n in ("input.step", "build.json", "processing.json"):
            try:
                os.unlink(d / n)
            except FileNotFoundError:
                pass
            except OSError as e:
                log(f"{d.name}: could not delete {n}: {e}")

    def process_one(self) -> bool:
        """Take the oldest request and answer it. Returns False when the queue is empty."""
        queue = self.pending()
        if not queue:
            return False
        _, d = queue[0]
        req, proc = d / "request.json", d / "processing.json"
        try:
            os.rename(req, proc)  # the claim
        except OSError as e:
            # Typically the server forgot to make the request dir writable for uid 10001. Leave it alone for a
            # while (the next oldest request goes first), say so once, and try to answer it with an error.
            self.skip_until[d.name] = time.monotonic() + CLAIM_BACKOFF_S
            log(f"{d.name}: cannot claim request ({e}); skipping it for {CLAIM_BACKOFF_S:.0f}s")
            try:
                self._respond(d, unreadable(None, self._filename_from(req), MSG_UNCLAIMABLE, time.monotonic(), self.version))
                self.skip_until[d.name] = time.monotonic() + STALE_SECONDS  # answered: don't look again
            except OSError as e2:
                log(f"{d.name}: could not answer it either ({e2})")
            return True
        started = time.monotonic()
        filename = self._filename_from(proc)
        op = self._op_from(proc)
        self.busy = True
        self.write_heartbeat()
        try:
            resp = self._build(d, filename, started) if op == "build" else self._analyse(d, filename, started)
        except Exception as e:  # never leave a request without an answer
            log(f"{d.name}: unexpected error: {e!r}")
            if op == "build":
                self._remove_outputs(d)
            resp = unreadable(None, filename, MSG_BUILD_CRASH if op == "build" else MSG_CRASH, started, self.version)
        finally:
            self.busy = False
        try:
            self._respond(d, resp)
        except OSError as e:
            log(f"{d.name}: could not write response: {e}")
            self._remove_outputs(d)  # no answer, so no files either
        self._cleanup_job(d)
        log(f"{d.name}: {op} {resp.report.status}/{resp.report.kind} in {time.monotonic() - started:.2f}s")
        self.write_heartbeat()
        return True

    def _analyse(self, d: Path, filename: str, started: float) -> AnalyzeResponse:
        inp = d / "input.step"
        if not is_real_file(inp):
            return unreadable(None, filename, MSG_BAD_REQUEST, started, self.version)
        if os.lstat(inp).st_size > MAX_INPUT_BYTES:
            return unreadable(None, filename, MSG_TOO_BIG, started, self.version)
        with tempfile.TemporaryDirectory(prefix="geom-") as tmp:  # private (0700), always removed
            tmpdir = Path(tmp)
            copy = tmpdir / "input.step"
            fd = os.open(inp, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(fd, "rb") as src, open(copy, "wb") as dst:
                data = src.read(MAX_INPUT_BYTES + 1)
                if len(data) > MAX_INPUT_BYTES:
                    return unreadable(None, filename, MSG_TOO_BIG, started, self.version)
                dst.write(data)
            out = tmpdir / "out.json"
            result = self._run_child(copy, filename, out, tmpdir)
            # The child saves the report before it renders, so a render that died or hung still leaves an answer.
            saved: AnalyzeResponse | None = None
            if out.is_file():
                try:
                    saved = AnalyzeResponse.model_validate_json(out.read_text())
                except ValueError as e:
                    log(f"child left an invalid response: {e}")
            if saved is not None:
                if result != "ok":
                    log(f"child {result} after saving its report: answering with the report without renders")
                return saved
            if result == "timeout":
                return unreadable(copy, filename, MSG_TIMEOUT, started, self.version)
            return unreadable(copy, filename, MSG_CRASH, started, self.version)

    # ------------------------------------------------------------ build requests (op "build")
    def _read_small(self, p: Path, limit: int) -> bytes | None:
        """The bytes of a regular file of at most `limit` bytes, never following a symlink; else None."""
        if not is_real_file(p) or os.lstat(p).st_size > limit:
            return None
        try:
            fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW)
        except OSError:
            return None
        with os.fdopen(fd, "rb") as f:
            data = f.read(limit + 1)
        return None if len(data) > limit else data

    def _build(self, d: Path, filename: str, started: float) -> AnalyzeResponse:
        self._remove_outputs(d)  # whatever an earlier attempt left
        raw = self._read_small(d / "build.json", MAX_BUILD_JSON)
        if raw is None:
            return unreadable(None, filename, f"{MSG_BUILD_BAD} (build.json is missing, not a plain file, or bigger than {MAX_BUILD_JSON // (1024 * 1024)} MB).", started, self.version)
        try:
            req = parse_build_request(raw)
        except ValueError as e:
            return unreadable(None, filename, f"{MSG_BUILD_BAD} ({str(e)[:300]}).", started, self.version)
        with tempfile.TemporaryDirectory(prefix="geom-") as tmp:  # private (0700), always removed
            tmpdir = Path(tmp)
            (tmpdir / "build.json").write_bytes(raw)
            copy: Path | None = None
            if req.kind == "plate_cut":
                inp = d / "input.step"
                if not is_real_file(inp):
                    return unreadable(None, filename, MSG_BUILD_NO_INPUT, started, self.version)
                if os.lstat(inp).st_size > MAX_INPUT_BYTES:
                    return unreadable(None, filename, MSG_TOO_BIG, started, self.version)
                copy = tmpdir / "input.step"
                try:
                    fd = os.open(inp, os.O_RDONLY | os.O_NOFOLLOW)
                except OSError:
                    return unreadable(None, filename, MSG_BUILD_NO_INPUT, started, self.version)
                with os.fdopen(fd, "rb") as src, open(copy, "wb") as dst:
                    data = src.read(MAX_INPUT_BYTES + 1)
                    if len(data) > MAX_INPUT_BYTES:
                        return unreadable(None, filename, MSG_TOO_BIG, started, self.version)
                    dst.write(data)
            outdir = tmpdir / "out"
            outdir.mkdir()
            out = tmpdir / "out.json"
            cmd = self.build_cmd(tmpdir / "build.json", copy, filename, outdir, out)
            result = self._run_cmd(cmd, tmpdir)
            saved: AnalyzeResponse | None = None
            if out.is_file():
                try:
                    saved = AnalyzeResponse.model_validate_json(out.read_text())
                except ValueError as e:
                    log(f"build child left an invalid response: {e}")
            if saved is None:
                return unreadable(None, filename, MSG_BUILD_TIMEOUT if result == "timeout" else MSG_BUILD_CRASH, started, self.version)
            if result != "ok":
                log(f"build child {result} after saving its report: answering with the report without renders")
            if saved.report.status != "ok":
                return saved  # a plain-words failure: no output files
            try:
                self._publish(outdir, d)
            except OSError as e:
                log(f"{d.name}: could not publish the output files: {e}")
                self._remove_outputs(d)
                return unreadable(None, filename, MSG_BUILD_PUBLISH, started, self.version)
            return saved

    def _publish(self, outdir: Path, d: Path) -> None:
        """Copy the child's files into the request dir: temp name (O_NOFOLLOW), mode 0644, then rename. output.step
        must exist; output.dxf is optional. On any error the caller removes what was copied."""
        if not is_real_file(outdir / "output.step"):
            raise OSError("the builder wrote no output.step")
        for name in OUTPUT_FILES:
            src = outdir / name
            if not is_real_file(src):
                continue
            if os.lstat(src).st_size > MAX_OUTPUT_BYTES:
                raise OSError(f"{name} is bigger than {MAX_OUTPUT_BYTES // (1024 * 1024)} MB")
            data = src.read_bytes()
            tmp = d / (name + ".tmp")
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o644)
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            os.chmod(tmp, 0o644)
            os.rename(tmp, d / name)

    def _apply_limits(self, pid: int) -> None:
        mem = self.max_mem_mb * 1024 * 1024
        cpu = int(self.timeout_s) + 10
        for res, lim in ((resource.RLIMIT_AS, (mem, mem)), (resource.RLIMIT_CPU, (cpu, cpu + 5)), (resource.RLIMIT_CORE, (0, 0))):
            resource.prlimit(pid, res, lim)

    def _run_child(self, src: Path, filename: str, out: Path, tmpdir: Path) -> str:
        return self._run_cmd(list(self.child_cmd(src, filename, out)), tmpdir)

    def _run_cmd(self, cmd: Sequence[str], tmpdir: Path) -> str:
        """Run one child under the wall-clock timeout and the memory / CPU limits: "ok", "timeout" or "crash"."""
        env = {
            "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
            "HOME": os.environ.get("HOME", "/tmp"),
            "MPLCONFIGDIR": os.environ.get("MPLCONFIGDIR", "/tmp/mpl"),
            "OPENBLAS_NUM_THREADS": "1",
            "OMP_NUM_THREADS": "1",
            "MKL_NUM_THREADS": "1",
            "PYTHONHASHSEED": "0",
            "ANALYZER_BUILD": os.environ.get("ANALYZER_BUILD", ""),
        }
        if "PYTHONPATH" in os.environ:
            env["PYTHONPATH"] = os.environ["PYTHONPATH"]
        err_path = tmpdir / "child.stderr"
        with open(err_path, "wb") as err_file:  # a file, not a pipe: a chatty child can't fill our memory
            proc = subprocess.Popen(
                list(cmd),
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=err_file,
                start_new_session=True,
                cwd=str(Path(__file__).resolve().parent.parent),
            )
            try:
                self._apply_limits(proc.pid)
            except (OSError, ValueError) as e:
                log(f"could not set child limits: {e}")
            try:
                proc.wait(timeout=self.timeout_s)
            except subprocess.TimeoutExpired:
                self._kill(proc)
                proc.wait()
                return "timeout"
        if proc.returncode != 0:
            log(f"child exited {proc.returncode}: {self._tail(err_path)}")
            return "crash"
        return "ok"

    @staticmethod
    def _tail(path: Path) -> str:
        try:
            with open(path, "rb") as f:
                f.seek(0, os.SEEK_END)
                f.seek(max(0, f.tell() - STDERR_TAIL))
                return f.read().decode("utf-8", "replace")
        except OSError:
            return ""

    @staticmethod
    def _kill(proc: subprocess.Popen) -> None:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            proc.kill()

    # ------------------------------------------------------------ main loop
    def run_forever(self) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        signal.signal(signal.SIGTERM, lambda *_: self.stop.set())
        signal.signal(signal.SIGINT, lambda *_: self.stop.set())
        self.recover()
        self.sweep_stale()
        threading.Thread(target=self._heartbeat_loop, daemon=True).start()
        log(f"watching {self.dir} (timeout {self.timeout_s}s, memory {self.max_mem_mb} MB, version {self.version})")
        while not self.stop.is_set():
            self.last_loop_at = time.monotonic()
            try:
                if time.monotonic() - self._last_sweep > STALE_SWEEP_EVERY:
                    self.sweep_stale()
                if not self.process_one():
                    self.stop.wait(POLL)
            except Exception as e:  # keep the loop alive whatever happens to one request
                log(f"loop error: {e!r}")
                self.stop.wait(POLL)
        log("stopped")


def main() -> int:
    qdir = Path(os.environ.get("GEOMETRY_QUEUE_DIR", "/data/cnc/queue"))
    Worker(qdir).run_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
