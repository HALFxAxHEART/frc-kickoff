import json
from pathlib import Path

from cnc_geometry.analyze import analyze_file

SELFTEST = Path(__file__).resolve().parents[1] / "selftest"


def test_selftest_matches_expected() -> None:
    step = SELFTEST / "selftest-plate.step"
    got = json.loads(analyze_file(step, "selftest-plate.step", render=False).response.report.model_dump_json())
    got["elapsed"] = 0
    got["analyzerVersion"] = "selftest"
    want = json.loads((SELFTEST / "selftest-plate.expected.json").read_text())
    assert got == want


def test_selftest_renders_are_png() -> None:
    import base64

    out = analyze_file(SELFTEST / "selftest-plate.step", "selftest-plate.step", render=True).response
    for img in (out.renders.iso, out.renders.top):
        assert img is not None and base64.b64decode(img)[:8] == b"\x89PNG\r\n\x1a\n"
