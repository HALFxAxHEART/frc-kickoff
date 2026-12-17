# apps/geometry: STEP analyzer (the only Python in the repo)

STEP file in, `AnalyzeResponse` JSON (a facts-only report + two PNG renders) out. The contract is
`packages/shared/src/cnc/report.ts` (Zod) and `cnc_geometry/report.py` (Pydantic): the output is built with the
Pydantic models, so it cannot drift. The TypeScript rules decide what is acceptable; this service only measures.

## How it runs

No HTTP. It is a **file-queue worker** so production can run it with `network_mode: none`:

```
<queue>/<uuid>/input.step      server writes
<queue>/<uuid>/request.json    server writes last, atomically ({"requestId","filename","createdAt"})
<queue>/<uuid>/processing.json worker claims by renaming request.json
<queue>/<uuid>/response.json   worker answers (AnalyzeResponse), atomically
<queue>/.heartbeat.json        {"at","analyzerVersion","busy","queued"} every 5 s
```

* oldest request first, one at a time; each analysis is a **child process** with a hard timeout
  (`ANALYZE_TIMEOUT_S`, 120) and an address-space limit (`ANALYZE_MAX_MEM_MB`, 1400);
* input over 50 MB, damaged files, timeouts and crashes all get an `unreadable` response with a plain-words
  `error`, never silence;
* the upload is copied (no symlinks followed) into a private temp dir that is always deleted;
* after a crash, a leftover `processing.json` is answered with "analyzer restarted ...";
  request dirs older than 1 h are removed at start and every 10 min;
* the child writes the report to out.json as soon as it exists and rewrites it with the renders afterwards, so a render
  that runs out of memory or time still gives the student a report (without pictures);
* a request the worker cannot claim (wrong permissions) is answered with an error if possible, then skipped for 60 s
  so it can't jam the queue;
* watchdog: if the main loop is silent for more than timeout + 60 s the worker exits with status 1 (Docker restarts
  on exit, not on "unhealthy"); the heartbeat carries `loopAgeS`/`maxLoopAgeS` and the healthcheck checks them;
* health = heartbeat file younger than 30 s and a live main loop (`python -m cnc_geometry.healthcheck`).

Run it locally:

```
cd apps/geometry
uv venv --python 3.11 && uv pip install --require-hashes -r requirements-dev.txt
GEOMETRY_QUEUE_DIR=/tmp/queue .venv/bin/python -m cnc_geometry.worker
.venv/bin/python -m cnc_geometry.cli part.step --out out/     # report.json, iso.png, top.png (same code path)
.venv/bin/python -m pytest tests
```

Set `OPENBLAS_NUM_THREADS=1` (the worker sets it for its child): otherwise numpy reserves GBs of address
space for BLAS threads and the memory limit bites.

Production: `docker-compose.yml` (network none, read-only root, tmpfs /tmp, cap_drop ALL, uid 10001, 1.5 GB,
pids 256, heartbeat healthcheck, queue bind mount `/data/frc-kickoff-cnc/queue`). The worker needs no writable
HOME; matplotlib's cache goes to `MPLCONFIGDIR=/tmp/mpl`. Set the build arg `ANALYZER_BUILD` to the git sha.

## What it reports (inches; plate frame: XY bbox min at 0,0, top face z=0, depths positive down)

1. Reads the STEP (OCC reads every unit as mm; everything is divided by 25.4), counts solids first
   (`multiple_bodies`, `no_solid`).
2. **Tube** if a cross-section at some station is a rectangle ring with constant wall (rounded outer corners ok);
   each wall is read like a thin plate (holes/cutouts), plus end squareness and end features.
3. **Plate** otherwise: pick the normal of the largest flat face; every face must be horizontal or a vertical wall
   (else `angled_face`, `non_planar_face`, `side_feature`). A floor/ceiling with material over it is an `undercut`;
   floors open to both faces are `two_sided`; floors that all open to one face decide which side is the top
   (parts are flipped if needed, and turned to the minimum-area rectangle).
4. The part is sliced between every pair of horizontal-face levels (OCC section). Shapely set algebra gives the
   void in each slice; "void in every slice" = through hole / cutout, a void with a floor = pocket (or a blind
   round hole), islands = material inside a pocket. Arcs stay exact: polygon vertices are tagged with their arc
   so a ring coming back from shapely is turned into exact line/arc segments again.
5. Inside corners (right turns, material on the left): exact arcs, sharp vertices, and runs of short lines that
   fit a circle (faceted fillets). Webs: minimum distance between every pair of boundaries of the same material
   region (outline<->feature, feature<->feature, floor rings), listed when < 0.5 in.
6. Renders: `iso` (matplotlib, shaded, dark background) and `top` (flat drawing, pocket floors shaded by depth).

## Known limits

See `/workspace/frc-kickoff/.cnc-build/phase1/HANDOFF.md` (kept with the proof, not in the repo).
