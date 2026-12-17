# CNC Part Checker + Auto-CAM (Onefinity) — plan

Goal: a student uploads a STEP file on the kickoff site and gets back, with no Fusion step:
1. a pass / warnings / can't-machine verdict checked against the 5090 CAD Standards 2027,
2. the minimum sheet size (or tube length) to grab,
3. renders (3D part + top-down toolpath over the stock),
4. a printable spec sheet (PDF),
5. a ready-to-run G-code file for the Onefinity.

Decided with Michel 2026-12-16. Status: **building (phases 1-3 in parallel), started 2026-12-16.**

## Fixed inputs (from Michel)
- Machine: Onefinity **Foreman 48x48**, **Redline** controller, **80 mm spindle**. No tool changer.
- Tool: **one bit only** — SpeTool 1/8" single-flute O-flute upcut, 1/4" shank, coated carbide.
  Every job is single-tool. Plywood gets a "top face may fuzz (upcut)" note.
- Materials: 6061 plate, polycarbonate, HDPE/UHMW, plywood/MDF, Delrin, and **6061 box tube** (on the tube jig).
- Workholding: **edge clamps, at most 1/8" bite** -> keep-out band = 1/8" + safety margin, tabs on all through-profiles.
  Tube is side-clamped on the jig (`/workspace/onefinity-frc`), so the full top face is cuttable.
- Design rules: `/workspace/frc-2027/cad-standards/cad-standards.html` (5090 CAD Standards 2027).
- Access: **open to all** — no mentor approval gate (Michel's call). Spec sheet still carries the safety checklist.
- Retention: failed uploads deleted after **60 days**; passed kept **1 year**; a "keep forever" flag overrides.
- Host: work NUC `ss-nuc-01` Coolify (where kickoff already runs).
- Vac/air: M7 = vacuum, M8 = air, M9 = off (matches onefinity-frc README).

## Checks (from the CAD standards)
| Check | Rule | Result if broken |
|---|---|---|
| 2.5D-ness | every face is horizontal or vertical, all features cut from the top | **can't machine** (side holes, 3D surfaces, undercuts) |
| Thickness | 1/16, 1/8, 1/4 (plate); 1/4, 1/2 etc. for plastic/wood | warning if non-stock |
| Size | fits the 48x48 bed minus clamp band | can't machine |
| Inside corners | fillet >= 0.10" (bit radius 0.0625" is the hard limit) | < 0.0625 = can't machine as drawn; < 0.10 = warning |
| Hole sizes | 0.201 / 0.266 / 0.177 / 0.196 / 0.166, bearing 1.125, hex, MAXSpline | odd size = warning (close-fit, 10-24, etc.) |
| Small holes | < 1/8" can't be cut | can't machine (drill by hand note) |
| Ribs / border / bearing ring / bolt boss | >= 0.14 / 0.125 / 0.20 / 0.30 | warning |
| Pockets in polycarb | not allowed | warning |
| Tube | 2x1 / 1x1, holes on 1/2" grid, holes only on one face per setup | warning / flip-part note |

Router fits (bearing bore, hex, MAXSpline) are blank in the standards: tool ships a **test-coupon** G-code to cut on day 1; Michel enters the measured offsets into settings.

## Architecture
- `apps/geometry` (new, **Python** — the only exception to the TS rule, because nothing in TS reads STEP reliably):
  CadQuery/OCP. STEP -> classify (plate / tube / not machinable), extract outline, holes, pockets with depths,
  measure corner radii and wall widths, render PNGs. Runs as a file-queue worker with no network (see build log).
- `packages/shared/src/cnc/` (TS): rules, materials + feeds/speeds table, CAM (profile w/ tabs, helical holes,
  pocket clearing, ramp entries, climb/conventional per material), Redline G-code post, toolpath preview SVG.
- `apps/server`: tRPC routes (upload, job status, download), Postgres tables (jobs, files, retention), daily cleanup.
- `apps/web`: new `/cnc` page — drag/drop, verdict, warnings, renders, sheet size, download G-code + PDF spec sheet.
- Files on a persistent Coolify volume on the NUC.

## Phases (each: build -> prove -> independent review)
1. **Geometry analyzer** — STEP in, JSON report + renders out. Proof: 10+ real FRC parts (parts library + 5090 elevator plates + deliberately bad parts) classified correctly, numbers hand-checked.
2. **CAM + post** — toolpaths + G-code. Proof: G-code re-parsed and drawn over the part outline (backplot) for every test part; depths/tabs/clamp band checked by script; feeds/speeds traced to sources.
3. **Web page + spec sheet PDF** — Proof: puppeteer click-through upload -> report -> download; every PDF page rendered and looked at.
4. **Storage, retention, deploy on ss-nuc-01** — Proof: live upload on kickoff.stapulasolutions.com; retention job tested with back-dated rows.
5. **Michel's machine test** — air cut, then scrap cut of the test coupon and one real plate. Only after this is it "done".
Later: tube-jig mode polish, nesting several parts on one sheet.

## Build log
- [x] Contracts: `packages/shared/src/cnc/report.ts` (Zod) = `apps/geometry/cnc_geometry/report.py` (Pydantic),
      shared fixture JSONs checked by both test suites. CAM entry points in `types.ts`.
- [x] Facts researched (sources in code comments + spec sheet): Redline = RealTime CNC RTS-X controller
      (not Buildbotics). Supported: G0-G4, G17-19, G20/21, G53, G54-59, G90/91, G92, M0/2/3/5/7/8/9/30.
      NOT supported: G40-43, G64, G94, canned cycles -> CAM does its own tool-radius offsets; arcs are G2/G3
      with incremental IJ; helixes split into half circles; parenthesis comments only; `.ngc`; `%` first/last.
      M3 S<rpm> drives the Redline VFD and the controller waits for speed (no dwell). Max 24,000 rpm.
      80 mm Onefinity spindle = air-cooled 1.5 kW or 2.2 kW, ER20. Feeds: conservative, from the Amana
      O-flute charts, SpeTool's aluminum Q&A and Onefinity forum reports — **verify on scrap**.
- [x] Sandbox decision: the STEP parser runs as a separate worker container with **no network**, read-only
      filesystem, no capabilities; it talks to the server only through a shared queue folder.
- [ ] Phase 1 geometry · [ ] Phase 2 CAM · [ ] Phase 3 web + PDF · [ ] Phase 4 deploy · [ ] Phase 5 machine test (Michel)

## Open items
- Which 80 mm spindle (1.5 kW / 2.2 kW): check the VFD label; doesn't change the feeds (both cap at 24,000 rpm).
- Vac/air relays on the Redline outputs (M7 = output 0, M8 = output 1) still to be wired.

## Must run without Michel (added 2026-12-16, his requirement)
"Once it is made I want it to always work without me." So, as part of phase 4 and checked in review:
- Coolify **health checks** on both apps (web/server + geometry) with restart-on-failure; memory limits set.
- Geometry jobs run in a **queue with a timeout** (e.g. 120 s) and a max upload size (e.g. 50 MB); a bad STEP
  gives a clear "couldn't read this file" verdict, never a hung page or crashed server.
- Retention cleanup runs **inside the server on a timer** (no external cron to forget), logs what it deleted,
  and is idempotent. Disk guard: refuse uploads + alert if the volume is >85% full.
- Errors -> **GlitchTip** (errors.stapulasolutions.com -> Discord); **Uptime Kuma** monitor on /cnc health.
- Postgres + uploaded files included in the NUC nightly backup.
- All dependency versions **pinned** (Python requirements with hashes/lockfile, bun.lock), Docker base images pinned.
- Self-test endpoint: runs a bundled known-good STEP through analyze+CAM and compares to the stored expected
  result; Uptime Kuma hits it daily, so a silent regression alerts.
- A short `docs/cnc-ops.md` in the repo: what can break, how it alerts, how to fix.
