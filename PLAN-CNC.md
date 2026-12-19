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
- Host: the work NUC's Coolify (where kickoff already runs).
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
4. **Storage, retention, deploy on the work NUC** — Proof: live upload on kickoff.stapulasolutions.com; retention job tested with back-dated rows.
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

## Phase 6 — Lightening tools (queued by Michel 2026-12-17, starts after phase 4 is live)
Two generators, both feeding the existing checker + CAM (same rules, same G-code post, same spec sheet).

### 6a. Plate auto-lightening (upload a plate, get pockets)
- Holes and outline are taken as final; keep-outs from the CAD standards: bolt boss 0.30", bearing ring 0.20",
  outer border 0.125", ribs >= 0.14", inside fillets >= 0.10" (1/8" bit). Never pocket polycarb / bumper mounts.
- Patterns = **what FRC teams actually use** (research + cite real examples before building, e.g. SDS/WCP/REV plates,
  Onshape Part Lighten / Vent FeatureScripts): load-path triangle truss between holes (default), isogrid triangles,
  honeycomb/hex, circular lightening holes, slots/obround, and radial "lightning" from a bearing. Add any other
  pattern research shows is common.
- Live editor in the browser: drag rib nodes, add/delete ribs, sliders for rib width / fillet / border;
  shows weight before/after, % saved, rule violations in red, added cut time.
- Export: STEP (pockets cut from the ORIGINAL solid, so holes/outline stay exact -> re-import into Onshape),
  DXF, and "Send to CNC" (straight into the checker -> G-code + spec sheet).
- No FEA: say "re-check stress spots" like the standards do.

### 6b. Tube lightening / hole-pattern generator (no CAD upload needed)
- Inputs: tube size (2x1, 1x1, custom W x H x wall), length; which faces (any of the 4); per-face pattern
  (lightening holes, slots/obround, triangles, or a 1/2"-grid bolt-hole pattern); end offsets per face
  (e.g. 1" from the bottom, 2" from the top); spacing, hole size, edge margin from the tube corners.
- Output: ONE program per face, run in order with the flip shown between them ("run face A, flip 90 deg toward you,
  run face B" ...), each with its own zero instructions on the tube jig; spec sheet lists the flip order.
- Same rules: free-fit hole sizes, wall margins, 1/2" grid, tube board zero (Z0 top of tube board).
- Preview: 3D tube with the pattern + per-face toolpath view; export STEP of the lightened tube for Onshape.

Proof: research table of common FRC patterns with sources; generated parts checked by the existing rules engine
and backplot checker; puppeteer drag/slider test; STEP re-imports cleanly (CadQuery reload + volume check);
tube programs verified per face (correct face, offsets, flip order). Independent review before deploy.

### Phase 6 build log
- [x] Research (2026-12-17): common FRC patterns with sources, `.cnc-build/phase6/research-patterns.md` (not in git).
      Most common: #10 holes on the 1/2" grid (tube, gussets), load-path truss/skeleton pockets (2471 Part Lighten
      style), slots in tube, then isogrid, round holes, hex. Thinner stock beats pocketing, so the tools say so.
- [x] Contracts: `packages/shared/src/cnc/lighten/contract.ts` (plate spec + rib graph layout, tube spec, BuildRequest
      for the worker's new "build" op, job origin). Generated parts go worker build -> STEP -> the normal analyzer,
      rules, CAM, G-code check and spec sheet, so they pass exactly the same checks as uploads.
- [ ] 6 generators (shared TS) · [ ] worker build op · [ ] server routes/pipeline/self-test · [ ] web editor + tube page
- [ ] independent review · [ ] security audit · [ ] deploy + live self-test (now incl. one lightened plate + one tube)
- Decisions: bolt boss = 0.30" radial web from the hole edge (same as the rules engine). Tube patterns ignore the side clamps
  (they press the tube's sides; the whole top face is cut). UNMEASURED: whether clamp bodies/bolts stand above a 1 in tube
  and clear the 5.5 in spindle boot, so the setup note and spec sheet tell the student to check before the first run.
  Clamps sit on odd whole inches.

### Phase 6 — LIVE 2026-12-17
Plate lightening (/cnc/lighten/:jobId) and the tube generator (/cnc/tube) are deployed. They were merged from four builder
branches and given one review plus a fix round: the generator runs in a worker thread with a 10 s limit and counts every
try, the size limits agree end to end, the server checks the tube spec (clamps, sizes), and errors are written in words.
Lightening defaults to through cuts with tabs, because clearing blind pockets with the 1/8 in bit took about 3-4x longer.
Tube zero stays on the tube board, so there is no re-zero after a flip. The live self-test now also builds one lightened plate and one tube.
Still open (Michel): phase 5 air/scrap cut, including a first lightened plate and a first tube.

## Phase 7 — tube clamps, vendor hole patterns, more lightening, text (planned 2026-12-17)
Michel's requests and answers:
- **Side clamps.** The tube clamps press on the sides and nothing sits above the top face, so the whole top face is
  cuttable end to end. Remove the clamp no-cut bands: in the generator, in the CAM, and as the red bands in the editor.
  Clamp positions stay only as a setup note. The bit must still not cut into a side face that a clamp touches, so
  keep the existing edgeMargin.
- **Vendor bolt patterns** (tube presets that match bought tube, so team parts bolt to both):
  - WCP punched tube: #10 holes on a 0.5 in grid.
  - SWYFT Tube "Grid": 10-32 holes at 0.5 in, milled. Also "Grid + Bearing", which adds 1.125 in bearing bores.
  - Also REV MAXTube grid and AndyMark pre-drilled, if they are cheap to add.
  - Get the exact diameter, rows across each face, row positions, end offset, and opposite-face alignment by
    measuring the vendor STEP/drawing downloads. Nothing published as text was enough
    (.cnc-build/phase7/research.md). Any value that can't be measured is listed in the UI as "unverified".
- **More lightening patterns.** Plate and tube: double/alternating triangles (two rows, flipped), nested triangles
  (triangle inside a triangle), diamonds, X-truss, chevrons, obround slots, staggered circles. All of them keep the
  5090 minimums (rib 0.14, border 0.125, fillet 0.10, boss 0.30).
- **Text** (student picks one of two modes per job):
  - **Engraved:** a shallow carve, default 0.02 in. Letters are cleared with the 1/8 in bit; stroke width ≥ 0.13 in.
  - **Cut through:** an OFL stencil font, so letter centres stay attached. Through-text counts as lightening and must
    keep the same rib and border rules. Minimum height is checked against the bit: about 0.5 in engraved and 0.75 in
    through, confirmed by the builder's own test.
  - Text goes on plates and on tube faces. Glyph outlines are made in TypeScript (opentype.js or similar, pinned),
    then arc-fitted like the pockets.
- **Proof:** tests per pattern and per text mode, the selftest still green, and one puppeteer pass with screenshots.
  Then one cheap review, and a deploy with Michel's OK.

### Phase 7 — LIVE 2026-12-18
Side clamps (whole top face cut; spindle-clearance check added to setup text and first-run checklist), 7 new plate and tube
lightening patterns, engraved and through text, WCP / SWYFT vendor tube presets (ALL UNVERIFIED, flagged in the UI and on the spec
sheet), tube reader fixes (triangle pattern on tube works). Also fixes a phase 6 bug: plates with pockets too small for the 1/8 in bit
came out "can't machine"; pockets now must hold a 0.375 in circle. Live self-test passes (plate, lighten, tube).
Open for Michel: confirm clamp bodies sit below the tube top; measure real WCP/SWYFT tube to verify the presets; air cut (phase 5).

## Phase 8 — tube vendor, plug holes, text placement, fonts (planned 2026-12-18)
Michel's requests:
- **Tube vendor is a team choice, not a per-face preset.** All 5090 tube comes from one vendor. Offer exactly two:
  - WCP punched grid (#10 on a 0.5 in grid).
  - SWYFT Grid + Bearing (10-32 on a 0.5 in grid plus 1.125 in milled bearing holes).
    Source: swyftrobotics.com/structure/swyft-super-tube?variant=50935967908134, SKU SR-TUBE-125-GRIDBRG-2X1-47,
    2x1 only, 0.125 or 0.0625 wall. Bearing spacing, rows and end offset are not on the page, so they stay UNVERIFIED.
  - The vendor choice is a mentor Setting (PIN) with a per-job override. It fills every face. Remove the other presets.
- **Tube plug holes at the ends.** Option: bolt holes near each end so a tube plug can be bolted in.
  - Measure the WCP tube plug STEPs in /workspace/frc-parts-library/vendor/wcp/tube-plugs (WCP-0373..0383) for the
    hole spacing and the distance from the end. Use 1x1 and 2x1 plugs where they exist.
  - Per end: on/off; which faces (default the two side faces the plug bolts through); 1 or 2 bolts.
  - Plug holes are kept clear of the pattern (no pattern feature within a rib of them).
- **Text placement.**
  - New text defaults to centred on the top face.
  - Text has a clear zone: no pattern holes or cutouts inside the text's box grown by a margin (default 0.25 in).
  - Orientation choice: along the tube (horizontal, reads along the length) or across it (vertical, 90 deg).
  - Plates keep the free angle.
- **Fonts.** Several fonts good for cutting and engraving, all OFL, vendored with licences. Through mode keeps bridging any
  font, and stencil fonts are marked "best for cut-through".
  - Stencil: Allerta Stencil, Saira Stencil One, Big Shoulders Stencil.
  - Bold sans: Russo One, Black Ops One, Oswald Bold, Bebas Neue.
  - The 5090 brand wordmark is Copperplate Gothic Bold style, which is commercial and can't be shipped in a public repo.
    Ship the closest OFL lookalike as "5090 brand (lookalike)", and if the team owns the real font, it is dropped on the server's data
    volume (/data/cnc/fonts/brand.ttf, never in git) and replaces the lookalike. There is no upload page (less attack surface). The minimum letter height is re-measured per font.

### Phase 8 — LIVE 2026-12-19
Tube vendor = mentor setting (WCP grid / SWYFT Grid+Bearing, UNVERIFIED layouts), WCP plug holes at the ends (far-end holes run
in their own end-swap programs, referenced from the stop), text centred with a clear zone, along/across on tube, engraved text on
tube (0.01-0.03 deep), 7 OFL fonts + brand lookalike (Cinzel Black; real brand.ttf on the data volume replaces it if added).
Live self-test passes. Open (Michel): verify SWYFT/WCP layouts and plug seat depth on real parts; air-cut an end-swap.
