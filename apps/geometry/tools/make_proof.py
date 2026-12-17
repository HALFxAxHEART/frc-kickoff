"""Build the phase-1 proof: run the corpus through the CLI, run the independent CAD check on each file, write
results.md, the per-file output folders, the flat reports/ folder (for the Zod validator) and a contact sheet.

  python tools/make_proof.py <proof_dir> <corpus_dir>      (corpus_dir has real/ and made/ subfolders)
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY = sys.executable

# what each generated part was designed to be (the hand-checked truth for parts we made ourselves)
DESIGN = {
    "selftest-plate": "6x4x0.25, 4x0.201 + 1x0.266 holes + 1x0.201 in pocket floor, R0.125 rect cutout, hex 0.5 AF, pocket 0.125 deep with island",
    "side-hole": "plate with a 0.2 hole drilled in from the side -> side_feature",
    "fillet-top": "R0.15 fillet on the top edges -> non_planar_face",
    "chamfer-edge": "0.08 chamfer on one edge -> angled_face",
    "pocket-corner-0p05": "pocket 0.125 deep with R0.05 corners -> corners 0.05",
    "pocket-corner-0p10": "pocket 0.125 deep with R0.10 corners -> corners 0.10",
    "thin-rib-0p08": "two cutouts 0.08 apart -> web 0.08",
    "odd-holes": "holes 0.19, 0.149, 0.25, 0.1",
    "too-big-50x30": "50x30x0.25 plate (size is reported; the rules reject it)",
    "two-sided": "pocket from the top and one from the bottom -> two_sided",
    "bottom-only-pocket": "pocket on the underside only -> plate, flipped (topNormal -Z)",
    "two-bodies": "two separate solids -> multiple_bodies",
    "tube-2x1-holes": "2x1x1/16 L12: three 0.201 holes at x=0.5,6,11.5 through top+bottom, one 0.266 through front+back at x=6",
    "tube-1x1": "1x1x1/16 L8: 0.201 holes at x=1 and 7 through top+bottom",
    "tube-angled-end": "2x1 tube with one end cut at 30 degrees -> ends angled",
    "tube-end-hole": "2x1 tube with a hole drilled into the end face -> endFeatures >= 1",
    "pocket-island": "pocket 0.125 deep with a round island",
    "hex-bore-0p5": "hex bore 0.5 across flats -> hint hex size 0.5",
    "polycarb-1-16": "1/16 thick plate, R0.25 corners, 2 holes 0.201",
    "rabbet": "0.125 step along one edge -> one pocket touching the outline, no inside corners",
    "counterbore": "counterbore 0.5 dia x 0.1, through 0.2, blind 0.3 dia x 0.12",
    "stepped-pocket": "pocket 0.1 deep with a second pocket 0.25 deep inside it (topDepth 0.1)",
    "tslot-undercut": "T-slot with a lip overhanging the groove -> undercut",
    "rotated-plate": "6x3 plate turned 37 degrees -> reported square, size 6x3",
    "vertical-plate": "5x3 plate standing on edge and turned 20 degrees -> reported flat 3x5? (axis mapping)",
    "slot": "slot 2.0 long x 0.3 wide -> hint slot size 0.3",
    "many-holes-300": "300 holes 0.201 on a 0.75 grid, must finish in seconds",
    "units-inch": "selftest plate exported in inch units (same result as mm)",
    "units-mm": "selftest plate exported in mm units",
    "sphere": "a 2 in sphere -> not_plate_or_tube",
    "faceted-fillet": "cutout with R0.25 corners as 8-line polylines (-> 4 corners radius ~0.25) + sharp 0.5 square (4 corners radius 0)",
    "tube-countersunk": "countersunk hole in a 2x1x1/8 tube wall -> non_planar_face",
    "tube-angled-hole": "hole drilled at 30 degrees through a tube wall -> angled_face",
    "tube-blind-hole": "hole drilled only halfway into a tube wall -> blocked (blind feature)",
    "tube-short-L3": "2x1x1/16 tube only 3 in long -> still a tube, one 0.201 hole at x=1.5",
    "block-bore-0p9": "1x1x0.5 block with a 0.9 bore -> plate 0.5 thick with one 0.9 hole (not a side hole)",
    "dodecagon": "12-sided cutout 1.0 across corners -> a cutout, NOT a round hole",
    "dogbone": "1 in square cutout with 0.07 dogbone corners -> 4 corners r 0.07, hint rect",
    "pocket-straddle-island": "round island 0.6 dia in a pocket (two half arcs) + 0.3 hole straddling the pocket wall at (3.5, 2.0)",
    "garbage": "text that is not STEP -> unreadable",
    "empty": "zero-byte file -> unreadable",
    "truncated": "STEP cut off after 1500 bytes -> unreadable",
}


def run(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    env = dict(os.environ, OPENBLAS_NUM_THREADS="1", PYTHONPATH=str(ROOT))
    return subprocess.run(cmd, capture_output=True, text=True, env=env, cwd=ROOT)


def fmt_holes(pl: dict) -> str:
    hs = pl["features"]["holes"]
    if not hs:
        return "0"
    from collections import Counter

    c = Counter((h["diameter"], "" if h["through"] else "blind") for h in hs)
    shown = ", ".join(f"{n}x{d:g}{' ' + b if b else ''}" for (d, b), n in sorted(c.items()))
    return f"{len(hs)} ({shown if len(c) <= 4 else str(len(c)) + ' sizes: ' + ', '.join(f'{d:g}' for (d, _), _n in sorted(c.items())[:3]) + '...'})"


def row(name: str, rep: dict, check: dict | None, group: str) -> str:
    kind, blockers = rep["kind"], ",".join(b["code"] for b in rep["blockers"]) or "-"
    size = "x".join(f"{v:g}" for v in rep["size"])
    pl, tb = rep["plate"], rep["tube"]
    thick = holes = cuts = pockets = corner = web = "-"
    if pl:
        f = pl["features"]
        thick = f"{pl['thickness']:g}"
        holes = fmt_holes(pl)
        cuts = str(len(f["cutouts"]))
        depths = ", ".join("%g" % p["depth"] for p in f["pockets"])
        pockets = f"{len(f['pockets'])}" + (f" ({depths})" if depths else "")
        corner = f"{min(c['radius'] for c in f['insideCorners']):g}" if f["insideCorners"] else "none"
        web = f"{min(w['width'] for w in f['webs']):g}" if f["webs"] else "none"
    elif tb:
        thick = f"wall {tb['wall']:g}"
        nh = [(fc["face"], len(fc["features"]["holes"])) for fc in tb["faces"]]
        holes = f"{sum(n for _, n in nh)} (" + ", ".join(f"{fc}:{n}" for fc, n in nh) + ")"
        cuts = str(sum(len(fc["features"]["cutouts"]) for fc in tb["faces"]))
        pockets = f"ends {tb['ends']}, endFeatures {tb['endFeatures']}"
    if rep["status"] == "unreadable":
        kind, blockers = "unreadable", (rep["error"] or "")[:60]
    hand = ""
    if name in DESIGN:
        hand = f"design: {DESIGN[name]}. "
    if check:
        hand += f"{check['verdict']}: " + "; ".join(e.replace("ok: ", "") for e in check["evidence"][:12])
    return f"| {name} | {kind} | {thick} | {size} | {holes} | {cuts} | {pockets} | {corner} | {web} | {blockers} | {rep['elapsed']}s | {hand} |"


def main() -> int:
    proof, corpus = Path(sys.argv[1]), Path(sys.argv[2])
    out = proof / "out"
    (proof / "reports").mkdir(parents=True, exist_ok=True)
    (proof / "responses").mkdir(parents=True, exist_ok=True)
    rows: dict[str, list[str]] = {"real": [], "made": []}
    tops: list[tuple[str, Path]] = []
    verdicts: list[str] = []
    for group in ("real", "made"):
        for step in sorted((corpus / group).glob("*.step")):
            name = step.stem
            sub = out / group / name
            r = run([PY, "-m", "cnc_geometry.cli", str(step), "--out", str(sub)])
            if not (sub / "report.json").exists():
                rows[group].append(f"| {name} | CLI FAILED | | | | | | | | | | {r.stderr[-200:]} |")
                verdicts.append("FAIL")
                continue
            rep = json.loads((sub / "report.json").read_text())
            (proof / "reports" / f"{name}.json").write_text((sub / "report.json").read_text())
            # full AnalyzeResponse (with the base64 renders) for the Zod analyzeResponseSchema check
            resp = {"report": rep, "renders": {k: (None if not (sub / f"{k}.png").exists() else __import__("base64").b64encode((sub / f"{k}.png").read_bytes()).decode()) for k in ("iso", "top")}}
            (proof / "responses" / f"{name}.json").write_text(json.dumps(resp))
            c = run([PY, str(ROOT / "tools/independent_check.py"), str(step), str(sub)])
            check = json.loads(c.stdout.strip().splitlines()[-1]) if c.returncode == 0 and c.stdout.strip() else {"verdict": "FAIL", "evidence": [c.stderr[-300:]]}
            (sub / "independent-check.json").write_text(json.dumps(check, indent=1))
            verdicts.append(check["verdict"])
            rows[group].append(row(name, rep, check, group))
            if (sub / "top.png").exists():
                tops.append((name, sub / "top.png"))
    head = "| file | kind | thickness | size (in) | #holes (diameters) | #cutouts | #pockets (depths) | min inside corner | min web | blockers | time | hand-checked |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n"
    md = ["# Phase 1 results: geometry analyzer", "", "Generated by `apps/geometry/tools/make_proof.py`. Units: inches.",
          f"Independent check verdicts: {verdicts.count('PASS')} PASS, {verdicts.count('FAIL')} FAIL.", "",
          "The HAND-CHECKED column is `tools/independent_check.py`: CadQuery's own face/edge/solid queries (not the analyzer's slicing code), plus the design numbers for parts we generated ourselves.", "",
          "## Real parts (never committed: corpus/real)", "", head + "\n".join(rows["real"]), "",
          "## Generated parts (built by tools/make_test_parts.py)", "", head + "\n".join(rows["made"]), ""]
    (proof / "results.md").write_text("\n".join(md))
    contact_sheet(tops, proof / "contact-sheet-top.png")
    print(f"{verdicts.count('PASS')} PASS / {verdicts.count('FAIL')} FAIL; wrote {proof / 'results.md'}")
    return 0


def contact_sheet(tops: list[tuple[str, Path]], dest: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.image as mpimg
    import matplotlib.pyplot as plt

    cols = 5
    rows = (len(tops) + cols - 1) // cols
    fig, axes = plt.subplots(rows, cols, figsize=(cols * 4, rows * 3.1), facecolor="#0f1115")
    for ax in axes.flat:
        ax.axis("off")
    for ax, (name, p) in zip(axes.flat, tops):
        ax.imshow(mpimg.imread(p))
        ax.set_title(name, color="#e6edf3", fontsize=9)
    fig.tight_layout()
    fig.savefig(dest, dpi=80, facecolor="#0f1115")


if __name__ == "__main__":
    raise SystemExit(main())
