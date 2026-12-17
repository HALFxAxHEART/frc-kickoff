"""The fixture JSONs in packages/shared/src/cnc/fixtures must pass the Pydantic model (the Zod
schema checks the same files in report.test.ts), so the two sides can't drift apart silently."""
import json
from pathlib import Path

import pytest

from cnc_geometry.report import Report

FIXTURES = Path(__file__).resolve().parents[3] / "packages/shared/src/cnc/fixtures"


@pytest.mark.parametrize("path", sorted(FIXTURES.glob("*.json")), ids=lambda p: p.name)
def test_fixture_matches_model(path: Path) -> None:
    data = json.loads(path.read_text())
    report = Report.model_validate(data)
    # round trip: what Python emits must equal what it read (no renamed / dropped fields)
    assert json.loads(report.model_dump_json()) == data


def test_inconsistent_report_rejected() -> None:
    data = json.loads((FIXTURES / "plate-simple.json").read_text())
    data["kind"] = "tube"
    with pytest.raises(ValueError):
        Report.model_validate(data)
