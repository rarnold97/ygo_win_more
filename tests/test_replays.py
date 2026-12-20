import json
from pathlib import Path
from typing import Any

import pytest
from yugioh_tools.models import Combo, Dataset
from yugioh_tools.build import build_dataset, load_dataset
from yugioh_tools.replays import ReplayBundle, load_replays


def test_optional_bundle(tmp_path: Path) -> None:
    assert load_replays(tmp_path, load_dataset(Path("data"))).replays == []


def test_empty_checkpoint_rejected() -> None:
    with pytest.raises(ValueError, match="checkpoint"):
        ReplayBundle.model_validate(
            {
                "replays": [
                    {
                        "id": "x",
                        "guide_id": "g",
                        "combo_id": "c",
                        "title": "X",
                        "coverage": "partial",
                        "opening": {},
                        "nodes": [{"id": "s1", "conditions": []}],
                        "edges": [],
                    }
                ]
            }
        )


def test_actual_bundle_and_workbook_separation(tmp_path: Path) -> None:
    from yugioh_tools.workbooks import import_workbook

    dataset: Dataset = load_dataset(Path("data"))
    bundle: ReplayBundle = load_replays(Path("data"), dataset)
    build_dataset(dataset, tmp_path, replays=bundle)
    public: Dataset = Dataset.model_validate_json(
        (tmp_path / "content.json").read_bytes()
    )
    assert import_workbook(tmp_path / "combos.xlsx") == public
    assert public.guides == dataset.guides
    assert (
        ReplayBundle.model_validate_json((tmp_path / "replays.json").read_text())
        == bundle
    )


@pytest.mark.parametrize(
    "defect",
    [
        "unknown-condition-card",
        "wrong-topology",
        "unknown-instance",
        "cycle",
        "duplicate-replay",
    ],
)
def test_reject_invalid_sidecar(
    tmp_path: Path, defect: str, authored_sidecar: dict[str, Any]
) -> None:
    replay: dict[str, Any] = authored_sidecar
    if defect == "unknown-condition-card":
        replay["nodes"][0]["conditions"][0]["card_id"] = 999999999
    elif defect == "wrong-topology":
        replay["edges"][1]["source"] = "s2"
        replay["edges"][1]["target"] = "s1"
    elif defect == "unknown-instance":
        replay["edges"][0]["actions"][0]["moves"][0]["instance"] = "missing"
    elif defect == "cycle":
        replay["edges"][-1]["target"] = "s1"
    (tmp_path / "replays").mkdir()
    (tmp_path / "replays/x.json").write_text(json.dumps(replay))
    if defect == "duplicate-replay":
        (tmp_path / "replays/y.json").write_text(json.dumps(replay))
    with pytest.raises(ValueError):
        load_replays(tmp_path, load_dataset(Path("data")))


def test_initial_material_requires_live_field_host() -> None:
    from yugioh_tools.replays import BoardState

    with pytest.raises(ValueError, match="host"):
        BoardState.model_validate(
            {
                "instances": [
                    {"id": "host", "card_id": 1, "zone": "player:gy"},
                    {
                        "id": "material",
                        "card_id": 2,
                        "zone": "material",
                        "host": "host",
                    },
                ]
            }
        )


def test_historical_fixture_is_terminal_not_a_current_recovery() -> None:
    combo: Combo = Combo.model_validate_json(
        Path("tests/fixtures/replays/historical-lucina-graph.json").read_text()
    )
    assert combo.legality == "historical"
    assert any(
        b.target == "b1" and b.category == "interruption" for b in combo.branches
    )
    assert not any(b.source == "b1" for b in combo.branches)
    assert "stop" in next(s.action.lower() for s in combo.steps if s.id == "b1")


@pytest.fixture
def authored_sidecar() -> dict[str, Any]:
    return json.loads(
        Path("data/replays/trif-medius--lucina-to-theorealized-medius.json").read_text()
    )


@pytest.mark.parametrize(
    "defect",
    [
        "missing-sources",
        "no-demonstration",
        "no-text",
        "draft",
        "historical",
        "no-review-notes",
    ],
)
def test_reject_missing_publication_provenance(
    tmp_path: Path, defect: str, authored_sidecar: dict[str, Any]
) -> None:
    dataset: Dataset = load_dataset(Path("data"))
    combo: Combo = next(
        combo
        for guide in dataset.guides
        for combo in guide.combos
        if combo.id == authored_sidecar["combo_id"]
    )
    if defect == "missing-sources":
        del authored_sidecar["sources"]
    elif defect == "no-demonstration":
        authored_sidecar["sources"] = ["replay-text-check"]
    elif defect == "no-text":
        authored_sidecar["sources"] = ["post-october-lesson-54"]
    elif defect == "draft":
        combo.review = "draft"
    elif defect == "historical":
        combo.legality = "historical"
    elif defect == "no-review-notes":
        combo.review_notes = "  "
    (tmp_path / "replays").mkdir()
    (tmp_path / "replays/x.json").write_text(json.dumps(authored_sidecar))

    with pytest.raises(ValueError, match="publication provenance"):
        load_replays(tmp_path, dataset)


@pytest.mark.parametrize(
    ("defect", "error"),
    [
        ("pass", "Choose Resolve for the pending chain"),
        ("checkpoint", "checkpoint s5 not satisfied"),
        ("pending", "pending chain at checkpoint s5"),
    ],
)
def test_build_rejects_malformed_authored_route_without_replacing_artifacts(
    tmp_path: Path, defect: str, error: str, authored_sidecar: dict[str, Any]
) -> None:
    if defect == "pass":
        authored_sidecar["edges"][-1]["actions"][-1]["kind"] = "pass"
    elif defect == "checkpoint":
        authored_sidecar["nodes"][-1]["conditions"].append({"fact": "not-produced"})
    elif defect == "pending":
        authored_sidecar["edges"][-1]["actions"].pop()
    (tmp_path / "replays").mkdir()
    (tmp_path / "replays/x.json").write_text(json.dumps(authored_sidecar))
    dataset: Dataset = load_dataset(Path("data"))
    bundle: ReplayBundle = load_replays(tmp_path, dataset)
    output: Path = tmp_path / "generated"
    output.mkdir()
    (output / "replays.json").write_text("previous release")

    with pytest.raises(ValueError, match=error):
        build_dataset(dataset, output, replays=bundle)

    assert (output / "replays.json").read_text() == "previous release"
