"""Regenerate selftest/selftest-plate.step and selftest/selftest-plate.expected.json.
Run only when the analyzer's behaviour is meant to change, and read the diff: the expected file is the
hand-checked answer for the self-test plate (see selftest/README.md)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

import make_test_parts  # noqa: E402
from cnc_geometry.analyze import analyze_file  # noqa: E402


def normalise(report: dict) -> dict:
    report = dict(report)
    report["elapsed"] = 0
    report["analyzerVersion"] = "selftest"
    return report


def main() -> None:
    d = ROOT / "selftest"
    d.mkdir(exist_ok=True)
    step = d / "selftest-plate.step"
    make_test_parts.export(make_test_parts.selftest_plate(), step)
    r = analyze_file(step, "selftest-plate.step", render=False).response.report
    (d / "selftest-plate.expected.json").write_text(json.dumps(normalise(json.loads(r.model_dump_json())), indent=1) + "\n")
    print("wrote", step, "and expected json")


if __name__ == "__main__":
    main()
