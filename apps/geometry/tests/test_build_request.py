"""BuildRequest Pydantic mirror vs the shared fixtures (the Zod side is packages/shared/src/cnc/lighten/contract.test.ts)."""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from cnc_geometry import build_request as BR

FIXTURES = Path(__file__).resolve().parents[3] / "packages/shared/src/cnc/lighten/fixtures"
GOOD = sorted(p for p in FIXTURES.glob("*.json") if not p.name.startswith("bad-"))
BAD = sorted(FIXTURES.glob("bad-*.json"))


def load(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text())


def test_there_are_fixtures() -> None:
    assert len(GOOD) >= 2 and len(BAD) >= 5


@pytest.mark.parametrize("path", GOOD, ids=lambda p: p.name)
def test_good_fixture_round_trips(path: Path) -> None:
    req = BR.parse_build_request(path.read_text())
    assert json.loads(req.model_dump_json(exclude_unset=True)) == json.loads(path.read_text())


@pytest.mark.parametrize("path", BAD, ids=lambda p: p.name)
def test_bad_fixture_is_refused(path: Path) -> None:
    with pytest.raises(ValueError):
        BR.parse_build_request(path.read_text())


def test_segment_counts() -> None:
    assert BR.parse_build_request((FIXTURES / "plate-cut-two-pockets.json").read_text()).segments() == 13
    assert BR.parse_build_request((FIXTURES / "tube-2x1-four-faces.json").read_text()).segments() == 12


def mutate(name: str, fn) -> str:
    d = copy.deepcopy(load(name))
    fn(d)
    return json.dumps(d)


# things only this side checks (the Zod side lets them through)
def test_extra_fields_refused() -> None:
    with pytest.raises(ValueError):
        BR.parse_build_request(mutate("plate-cut-two-pockets.json", lambda d: d.update(sneaky=1)))
    with pytest.raises(ValueError):
        BR.parse_build_request(mutate("plate-cut-two-pockets.json", lambda d: d["cuts"][0].update(sneaky=1)))


def test_open_chain_refused() -> None:
    with pytest.raises(ValueError, match="closed chain"):
        BR.parse_build_request(mutate("plate-cut-two-pockets.json", lambda d: d["cuts"][2]["loop"]["segments"][1].update(b=[9.0, 9.0])))


def test_full_circle_arc_refused() -> None:
    def fn(d: dict) -> None:
        seg = d["cuts"][1]["loop"]["segments"][0]
        seg["b"] = seg["a"]
        d["cuts"][1]["loop"]["segments"] = [seg]

    with pytest.raises(ValueError, match="same point"):
        BR.parse_build_request(mutate("plate-cut-two-pockets.json", fn))


def test_arc_radii_must_agree() -> None:
    with pytest.raises(ValueError, match="same distance"):
        BR.parse_build_request(mutate("plate-cut-two-pockets.json", lambda d: d["cuts"][1]["loop"]["segments"][0].update(center=[4.1, 1.5])))


@pytest.mark.parametrize("bad", ["NaN", "Infinity", "-Infinity"])
def test_non_finite_numbers_refused(bad: str) -> None:
    text = json.dumps(load("plate-cut-two-pockets.json")).replace('"depth": 0.125', f'"depth": {bad}')
    assert bad in text
    with pytest.raises(ValueError):
        BR.parse_build_request(text)
    text = json.dumps(load("tube-2x1-four-faces.json")).replace('"wall": 0.0625', f'"wall": {bad}')
    with pytest.raises(ValueError):
        BR.parse_build_request(text)


def test_caps() -> None:
    d = load("plate-cut-two-pockets.json")
    d["cuts"] = [d["cuts"][0]] * (BR.MAX_POCKETS + 1)
    with pytest.raises(ValueError):
        BR.parse_build_request(json.dumps(d))
    t = load("tube-2x1-four-faces.json")
    t["faces"] = [{**t["faces"][0], "holes": [t["faces"][0]["holes"][0]] * (BR.MAX_TUBE_FEATURES_PER_FACE + 1)}]
    with pytest.raises(ValueError):
        BR.parse_build_request(json.dumps(t))
    # total segments over all loops
    d = load("plate-cut-two-pockets.json")
    loop = d["cuts"][0]["loop"]
    seg = loop["segments"][0]
    n = BR.MAX_SEGMENTS // BR.MAX_POCKETS + 2
    zig = [{"kind": "line", "a": [0.0, 0.0], "b": [1.0, 0.0]}, {"kind": "line", "a": [1.0, 0.0], "b": [0.0, 0.0]}] * (n // 2 + 1)
    d["cuts"] = [{"loop": {"segments": zig, "area": 0.0, "bbox": [0, 0, 1, 0]}, "depth": None}] * BR.MAX_POCKETS
    assert len(zig) * BR.MAX_POCKETS > BR.MAX_SEGMENTS and seg
    with pytest.raises(ValueError, match="too many segments"):
        BR.parse_build_request(json.dumps(d))


def test_garbage_input() -> None:
    for text in ["", "not json", "[]", "null", "42", "[" * 100_000, '{"kind": "tube"}']:
        with pytest.raises(ValueError):
            BR.parse_build_request(text)


def test_tube_sanity() -> None:
    with pytest.raises(ValueError, match="wall"):
        BR.parse_build_request(mutate("tube-2x1-four-faces.json", lambda d: d.update(wall=0.5)))
    with pytest.raises(ValueError, match="at most once"):
        BR.parse_build_request(mutate("tube-2x1-four-faces.json", lambda d: d.update(faces=[d["faces"][0], d["faces"][0]])))
