from copy import deepcopy
from typing import Any
import pytest
from yugioh_tools.models import Combo, Dataset


@pytest.fixture
def route() -> dict[str, Any]:
    return dict(
        id="synthetic",
        title="Synthetic route",
        variant="test",
        entry="a",
        citations=["s"],
        review="source-checked",
        steps=[
            dict(id="a", action="Summon", cards=[1], citations=["s"]),
            dict(id="b", action="Pass", citations=["s"]),
        ],
        branches=[dict(id="ab", source="a", target="b", condition="Continue")],
        outcomes=[
            dict(id="end", step="b", board=[1], usage="Use once", follow_up="Recover")
        ],
    )


def test_valid_graph(route: dict[str, Any]) -> None:
    combo: Combo = Combo.model_validate(route)
    assert combo.steps[0].zone is None


@pytest.mark.parametrize(
    "mutation", ["citation", "duplicate", "reference", "cycle", "unreachable"]
)
def test_bad_graph(route: dict[str, Any], mutation: str) -> None:
    data: dict[str, Any] = deepcopy(route)
    if mutation == "citation":
        data["steps"][0]["citations"] = []
    if mutation == "duplicate":
        data["steps"].append(data["steps"][0])
    if mutation == "reference":
        data["branches"][0]["target"] = "unknown"
    if mutation == "cycle":
        data["branches"].append(dict(id="ba", source="b", target="a", condition="loop"))
    if mutation == "unreachable":
        data["steps"].append(dict(id="c", action="Lost", citations=["s"]))
    with pytest.raises(ValueError):
        Combo.model_validate(data)


def test_dataset_rejects_unknown_sources(route: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        Dataset.model_validate(
            dict(guides=[dict(id="test", title="Test", combos=[route])])
        )


@pytest.mark.parametrize("format", ["OCG", "Master Duel", "TCG Traditional"])
def test_non_advanced_guides_rejected(format: str) -> None:
    with pytest.raises(ValueError):
        Dataset.model_validate(
            dict(guides=[dict(id="bad", title="Wrong scope", format=format)])
        )


def test_section_and_branch_card_references(route: dict[str, Any]) -> None:
    data: dict[str, Any] = dict(
        cards=[dict(id=1, name="Known")],
        sources=[dict(id="s", title="source", kind="creator")],
        guides=[
            dict(
                id="test",
                title="Test",
                sections=[dict(id="bad", title="Bad", body="Text", cards=[999])],
                combos=[route],
            )
        ],
    )
    with pytest.raises(ValueError):
        Dataset.model_validate(data)
    data["guides"][0]["sections"] = []
    route["branches"][0]["requirements"] = [dict(cards=[999], count=1)]
    with pytest.raises(ValueError):
        Dataset.model_validate(data)


def test_other_archetype_presentation() -> None:
    import json
    from pathlib import Path

    data: Dataset = Dataset.model_validate(
        json.loads(Path("tests/fixtures/other-guide.json").read_text())
    )
    assert data.guides[0].hero_cards == [1]
