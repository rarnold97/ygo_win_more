import json
from pathlib import Path

import pytest
from pytest import MonkeyPatch

from yugioh_tools.build import build_dataset, load_dataset, validate_dataset
from yugioh_tools.evidence import load_evidence
from yugioh_tools.models import Dataset, Deck, Finding, Guide, Source, Variant
from yugioh_tools.workbooks import import_workbook


def test_static_build_other_archetype(dataset: Dataset, tmp_path: Path) -> None:
    build_dataset(dataset, tmp_path)
    assert import_workbook(tmp_path / "combos.xlsx") == dataset
    assert (
        json.loads((tmp_path / "content.json").read_text())["guides"][0]["id"]
        == "synthetic"
    )
    assert (tmp_path / "schema.json").exists()
    assert (tmp_path / "csv" / "Steps.csv").exists()


def test_mirror_membership(dataset: Dataset, tmp_path: Path) -> None:
    from datetime import date

    dataset.sources.extend(
        [
            Source(id="one", title="Mirror one", kind="tournament"),
            Source(id="two", title="Mirror two", kind="tournament"),
        ]
    )
    first: Deck = Deck(
        id="original",
        main=[1],
        event="Regional",
        player="Alice",
        event_date=date(2026, 10, 25),
        sources=["one"],
        format="TCG Advanced",
        variant="Synthetic",
        banlist="2026-10-19",
    )
    mirror: Deck = first.model_copy(
        deep=True, update={"id": "mirror", "sources": ["two"]}
    )
    dataset.decks.extend([first, mirror])
    dataset.guides[0].deck_ids = ["original", "mirror"]
    dataset.guides.append(Guide(id="second", title="Second", deck_ids=["mirror"]))

    build_dataset(dataset, tmp_path)

    published: Dataset = Dataset.model_validate_json(
        (tmp_path / "content.json").read_text()
    )
    assert len(published.decks) == 1
    assert published.decks[0].sources == ["one", "two"]
    assert published.guides[0].deck_ids == ["original"]
    assert published.guides[1].deck_ids == ["original"]
    assert dataset.guides[1].deck_ids == ["mirror"]
    assert len(dataset.decks) == 2
    assert dataset.decks[0].sources == ["one"]


@pytest.mark.parametrize("classified_first", [False, True])
def test_mirror_classification_stays_with_guide(
    classified_first: bool, tmp_path: Path
) -> None:
    from datetime import date

    plain: Deck = Deck(
        id="plain", event="Regional", player="Alice", event_date=date(2026, 10, 25)
    )
    tagged: Deck = plain.model_copy(update={"id": "tagged", "variant_id": "engine"})
    dataset: Dataset = Dataset(
        decks=[tagged, plain] if classified_first else [plain, tagged],
        guides=[
            Guide(id="plain-guide", title="Plain", deck_ids=["plain"]),
            Guide(
                id="engine-guide",
                title="Engine",
                deck_ids=["tagged"],
                variants=[Variant(id="engine", title="Engine")],
            ),
        ],
    )
    build_dataset(dataset, tmp_path)
    published: Dataset = Dataset.model_validate_json(
        (tmp_path / "content.json").read_text()
    )
    canonical: str = dataset.decks[0].id
    assert [deck.id for deck in published.decks] == [canonical]
    assert published.decks[0].variant_id is None
    assert [guide.deck_ids for guide in published.guides] == [[canonical], [canonical]]
    assert published.guides[0].deck_variant_ids == {}
    assert published.guides[1].deck_variant_ids == {canonical: ["engine"]}
    assert import_workbook(tmp_path / "combos.xlsx") == published


def test_invalid_deck_filename_leaves_existing_output_untouched(
    dataset: Dataset, tmp_path: Path
) -> None:
    import pytest

    output: Path = tmp_path / "generated"
    output.mkdir()
    sentinel: Path = output / "sentinel.txt"
    sentinel.write_text("prior release")
    dataset.decks.append(Deck(main=[1]))
    dataset.decks[0].id = "../unsafe"

    with pytest.raises(ValueError, match="pattern"):
        build_dataset(dataset, output)

    assert sentinel.read_text() == "prior release"
    assert sorted(path.name for path in output.iterdir()) == ["sentinel.txt"]


def test_export_failure_leaves_existing_output_untouched(
    dataset: Dataset, tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    import pytest

    from yugioh_tools import build

    output: Path = tmp_path / "generated"
    output.mkdir()
    sentinel: Path = output / "sentinel.txt"
    sentinel.write_text("prior release")

    def fail_export(dataset: Dataset, path: Path) -> None:
        raise RuntimeError("injected export failure")

    monkeypatch.setattr(build, "export_workbook", fail_export)
    with pytest.raises(RuntimeError, match="injected export failure"):
        build_dataset(dataset, output)

    assert sentinel.read_text() == "prior release"
    assert sorted(path.name for path in output.iterdir()) == ["sentinel.txt"]


def test_cli_accepts_reviewed_dataset(dataset: Dataset, tmp_path: Path) -> None:
    import subprocess
    import sys

    source: Path = tmp_path / "dataset.json"
    source.write_text(dataset.model_dump_json())
    unrelated: Path = tmp_path / 'data/meta/editions'
    unrelated.mkdir(parents=True)
    (unrelated / 'broken.json').write_text('not an edition')
    output: Path = tmp_path / "site"
    result: subprocess.CompletedProcess[str] = subprocess.run(
        [
            sys.executable,
            "-m",
            "yugioh_tools",
            "build",
            "--dataset",
            str(source),
            "--data",
            str(tmp_path / 'data'),
            "--banlist",
            "data/TCG_banlists",
            "--output",
            str(output),
        ],
        capture_output=True,
        text=True,
        timeout=15,
    )
    assert result.returncode == 0, result.stderr
    assert (output / "content.json").exists()
    assert json.loads((output / "meta/index.json").read_text()) == {
        "current_id": None,
        "stale": False,
        "editions": [],
    }
    assert (output / "meta-index-schema.json").is_file()
    assert (output / "meta-edition-schema.json").is_file()


def medius_guide(dataset: Dataset) -> Guide:
    return next(g for g in dataset.guides if g.id == "trif-medius")


@pytest.fixture
def validated_library() -> tuple[Dataset, list[Finding]]:
    root: Path = Path("data")
    dataset: Dataset = load_dataset(root)
    findings: list[Finding] = validate_dataset(
        dataset, root / "TCG_banlists", evidence=load_evidence(root, dataset)
    )
    return dataset, findings


@pytest.fixture
def medius_only() -> Dataset:
    library: Dataset = load_dataset(Path("data"))
    guide: Guide = medius_guide(library)
    assert guide.deck_ids is not None
    members: set[str] = set(guide.deck_ids)
    return Dataset(
        cards=library.cards,
        sources=library.sources,
        decks=[deck for deck in library.decks if deck.id in members],
        guides=[guide],
    )


def test_medius_exports_only_post_banlist_routes(
    tmp_path: Path, validated_library: tuple[Dataset, list[Finding]]
) -> None:
    dataset: Dataset
    findings: list[Finding]
    dataset, findings = validated_library
    guide: Guide = medius_guide(dataset)
    assert any(
        section.id == "post-banlist" and section.citations for section in guide.sections
    )
    assert all(combo.legality == "current" for combo in guide.combos)
    destination: Path = tmp_path / "generated"
    build_dataset(dataset, destination, findings)
    published: Dataset = Dataset.model_validate_json(
        (destination / "content.json").read_text()
    )
    assert medius_guide(published).combos == guide.combos
    assert any("docs/replay-evidence.md" in s.notes for s in dataset.sources)
    assert all("docs/replay-evidence.md" not in s.notes for s in published.sources)
    assert (
        medius_guide(import_workbook(destination / "combos.xlsx")).combos
        == guide.combos
    )


def test_snapshot_identity_and_date_must_match(dataset: Dataset) -> None:
    from datetime import date

    import pytest

    from yugioh_tools.build import validate_dataset

    dataset.guides[0].banlist = "1900-01-01"
    with pytest.raises(ValueError):
        validate_dataset(dataset, Path("data/TCG_banlists/2026-10-19.md"))
    dataset.guides[0].banlist = "2026-10-19"
    dataset.guides[0].as_of = date(2026, 10, 18)
    with pytest.raises(ValueError):
        validate_dataset(dataset, Path("data/TCG_banlists/2026-10-19.md"))


def test_current_route_rejects_forbidden_branch_material(dataset: Dataset) -> None:
    import pytest

    from yugioh_tools.build import validate_dataset
    from yugioh_tools.models import Branch, Card, Requirement

    dataset.cards.append(Card(id=2, name="Elfnote Tinia"))
    combo = dataset.guides[0].combos[0]
    combo.legality = "current"
    combo.branches.append(
        Branch(
            id="test-branch",
            source="a",
            target="b",
            condition="Fallback",
            requirements=[Requirement(cards=[2], count=1)],
        )
    )
    with pytest.raises(ValueError, match="Elfnote Tinia"):
        validate_dataset(dataset, Path("data/TCG_banlists/2026-10-19.md"))


def test_youtube_lucina_route_preserves_replay_and_exports(
    tmp_path: Path, validated_library: tuple[Dataset, list[Finding]]
) -> None:
    from yugioh_tools.models import Combo

    dataset: Dataset
    findings: list[Finding]
    dataset, findings = validated_library
    guide: Guide = medius_guide(dataset)
    routes: dict[str, Combo] = {c.id: c for c in guide.combos}
    assert "lucina-to-theorealized-medius" in routes
    assert "lucina-to-photon-lord" in routes
    route: Combo = routes["lucina-to-photon-lord"]
    assert route.starters == [13597785] and route.legality == "current"
    assert {29301450, 4063756, 8165596} <= set(route.deck_requirements["extra"])
    assert 8165596 in route.outcomes[0].board
    assert "trif-yt-ars-magna" in route.citations
    build_dataset(dataset, tmp_path, findings)
    assert (
        medius_guide(import_workbook(tmp_path / "combos.xlsx")).combos == guide.combos
    )


def test_explicit_membership() -> None:
    medius: Guide = next(
        g for g in load_dataset(Path("data")).guides if g.id == "trif-medius"
    )
    assert medius.deck_ids is not None
    assert set(medius.deck_ids) == {"lou", "hank", "alexander", "user-sample"}
    assert medius.hero_cards[0] == 97556336


def test_combo_findings_identify_guide(dataset: Dataset) -> None:
    dataset.guides[0].deck_ids = []
    dataset.guides[0].combos[0].review = "draft"
    dataset.guides.append(
        dataset.guides[0].model_copy(deep=True, update={"id": "second"})
    )
    findings: list[Finding] = validate_dataset(
        dataset, Path("data/TCG_banlists/2026-10-19.md")
    )
    assert [(f.guide_id, f.record_id) for f in findings] == [
        ("synthetic", "test"),
        ("second", "test"),
    ]


def test_each_guide_uses_own_date(dataset: Dataset) -> None:
    from datetime import date

    from yugioh_tools.models import Card

    dataset.cards.append(Card(id=2, name="Perfectron Hydradrive Dragon"))
    dataset.decks = [
        Deck(id="sample", main=[2]),
        Deck(id="event", main=[2], event_date=date(2026, 11, 12)),
    ]
    dataset.guides[0].deck_ids = ["sample", "event"]
    path: Path = Path("data/TCG_banlists")
    before: list[Finding] = validate_dataset(dataset, path)
    assert [(f.record_id) for f in before if f.code == "pending-restriction"] == [
        "sample"
    ]
    dataset.guides.append(
        Guide(id="toon", title="Toon", deck_ids=[], as_of=date(2026, 12, 1))
    )
    medius_findings_after_adding_toon: list[Finding] = validate_dataset(dataset, path)
    assert before == medius_findings_after_adding_toon


def test_later_snapshot_preserves_published_medius(
    tmp_path: Path, medius_only: Dataset
) -> None:
    from datetime import date

    snapshot: str = Path("data/TCG_banlists/2026-10-19.md").read_text()
    (tmp_path / "october.md").write_text(snapshot)
    (tmp_path / "december.md").write_text(
        snapshot.replace("Effective date: 2026-10-19", "Effective date: 2026-12-01")
    )
    before: list[Finding] = validate_dataset(medius_only, tmp_path)
    medius_only.guides.append(
        Guide(
            id="synthetic-december",
            title="Later guide",
            deck_ids=[],
            banlist="2026-12-01",
            as_of=date(2026, 12, 19),
        )
    )
    assert before == validate_dataset(medius_only, tmp_path)
    guide: Guide = medius_guide(medius_only)
    assert guide.as_of == date(2026, 10, 28)
    assert all(c.legality == "current" for c in guide.combos)


def test_event_before_first_snapshot_is_an_observation(dataset: Dataset) -> None:
    from datetime import date

    dataset.decks = [Deck(id="older", main=[1], event_date=date(2026, 10, 18))]
    findings: list[Finding] = validate_dataset(dataset, Path("data/TCG_banlists"))
    assert any(
        f.record_id == "older" and f.code == "snapshot-not-effective" for f in findings
    )


def test_medius_legacy_check_does_not_transfer_to_another_banlist(
    tmp_path: Path, medius_only: Dataset
) -> None:
    snapshot: str = Path("data/TCG_banlists/2026-10-19.md").read_text()
    (tmp_path / "earlier.md").write_text(
        snapshot.replace("Effective date: 2026-10-19", "Effective date: 2026-10-18")
    )
    medius_guide(medius_only).banlist = "2026-10-18"
    with pytest.raises(ValueError, match="release"):
        validate_dataset(medius_only, tmp_path)


def test_public_exports_omit_local_paths(dataset: Dataset, tmp_path: Path) -> None:
    from zipfile import ZipFile

    from yugioh_tools.workbooks import export_workbook

    private: str = "video_transcripts/private-lesson.md"
    dataset.sources[0].path = private
    dataset.sources[0].sha256 = "a" * 64
    original: Dataset = dataset.model_copy(deep=True)
    site: Path = tmp_path / "site"
    build_dataset(dataset, site)
    public: Dataset = Dataset.model_validate_json((site / "content.json").read_bytes())
    assert dataset == original
    assert public.sources == [original.sources[0].model_copy(update={"path": None})]
    assert import_workbook(site / "combos.xlsx") == public
    assert private not in (site / "content.json").read_text()
    assert private not in (site / "csv/Sources.csv").read_text()
    with ZipFile(site / "combos.xlsx") as book:
        assert all(private.encode() not in book.read(name) for name in book.namelist())
    authoring: Path = tmp_path / "private.xlsx"
    export_workbook(dataset, authoring)
    assert import_workbook(authoring) == original


def test_combined_workbook_cli(tmp_path: Path) -> None:
    import subprocess
    import sys

    site: Path = tmp_path / "site"
    reviewed: Path = tmp_path / "reviewed.json"
    cli: list[str] = [sys.executable, "-m", "yugioh_tools"]
    subprocess.run(
        cli + ["build", "--output", str(site)], check=True, capture_output=True
    )
    original: Dataset = Dataset.model_validate_json(
        (site / "content.json").read_bytes()
    )
    subprocess.run(
        cli + ["import-workbook", str(site / "combos.xlsx"), "--output", str(reviewed)],
        check=True,
    )
    assert Dataset.model_validate_json(reviewed.read_bytes()) == original
    import shutil

    root: Path = tmp_path / "evidence"
    research: Path = root / "research"
    research.mkdir(parents=True)
    shutil.copytree("data/TCG_banlists", root / "TCG_banlists")
    name: str
    for name in ("advice.json", "releases.json"):
        shutil.copyfile(Path("data/research") / name, research / name)
    for name in ("finishes.json", "engines.json", "study_exclusions.json"):
        (research / name).write_text("not part of the workbook")
    flags: list[str] = ["--dataset", str(reviewed), "--data", str(root)]
    assert (
        subprocess.run(cli + ["validate", *flags], capture_output=True).returncode != 0
    )
    command: str
    for command in ("validate", "build"):
        run: subprocess.CompletedProcess[str] = subprocess.run(
            cli + [command, *flags, "--with-evidence", "--output", str(site)],
            capture_output=True,
            text=True,
        )
        assert run.returncode == 0, run.stderr
    assert import_workbook(site / "combos.xlsx") == original
    assert Dataset.model_validate_json((site / "content.json").read_bytes()) == original
    assert not json.loads((site / "meta/index.json").read_text())["editions"]
    assert not json.loads((site / "replays.json").read_text())["replays"]
    study: dict = json.loads((site / "study.json").read_text())
    assert study["advice"] and not study["usage"] and not study["samples"]
    (research / "releases.json").unlink()
    assert (
        subprocess.run(
            cli + ["validate", *flags, "--with-evidence"], capture_output=True
        ).returncode
        != 0
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("url", "javascript:alert(1)"),
        ("url", "http://127.1/a"),
        ("url", "data/cache/private.json"),
        ("url", "https://example.org/?file=/Users/editor/lesson.md"),
        ("url", "https://example.org/?file=%2FUsers%2Feditor%2Flesson.md"),
        ("notes", "see https://example.org/#%2FUsers%2Feditor%2Flesson"),
        ("notes", "notes/lesson.md"),
        ("body", "see notes%2Flesson%2Emd"),
        ("notes", "see data/cache/private.json"),
        ("notes", "see https://example.com@localhost/a"),
        ("body", "see data/cache/private.json"),
        ("body", "javascript:alert(1)"),
    ],
)
def test_private_guide_rollback(
    dataset: Dataset, tmp_path: Path, field: str, value: str
) -> None:
    site: Path = tmp_path / "site"
    build_dataset(dataset, site)
    before: bytes = (site / "combos.xlsx").read_bytes()
    setattr(
        dataset.guides[0].sections[0] if field == "body" else dataset.sources[0],
        field,
        value,
    )
    with pytest.raises(ValueError):
        build_dataset(dataset, site)
    assert (site / "combos.xlsx").read_bytes() == before


def test_public_link_survives_export(dataset: Dataset, tmp_path: Path) -> None:
    link: str = "https://example.org/guides/lesson.md?topic=deck%20lists#turn-1"
    dataset.sources[0].url = link
    build_dataset(dataset, tmp_path)
    assert import_workbook(tmp_path / "combos.xlsx").sources[0].url == link


@pytest.mark.parametrize("linked_root", [True, False])
def test_art_only_regular_images(
    dataset: Dataset, tmp_path: Path, linked_root: bool
) -> None:
    from PIL import Image

    site: Path = tmp_path / "site"
    art: Path = site / "art"
    art.mkdir(parents=True)
    Image.new("RGB", (2, 2)).save(art / "1.jpg")
    image: bytes = (art / "1.jpg").read_bytes()
    (art / "2.jpg").symlink_to(art / "1.jpg")
    (art / "private.json").write_text("private")
    (art / "3.jpg").write_text("private")
    truncated: Path = art / "4.jpg"
    Image.new("RGB", (64, 64)).save(truncated)
    truncated.write_bytes(truncated.read_bytes()[:-8])
    (art / "nested").mkdir()
    if linked_root:
        art.rename(tmp_path / "private")
        art.symlink_to(tmp_path / "private")
    build_dataset(dataset, site)
    assert sorted(p.name for p in art.glob("*")) == ([] if linked_root else ["1.jpg"])
    if not linked_root:
        assert (art / "1.jpg").read_bytes() == image


@pytest.mark.parametrize(
    "note",
    [
        "see /Users/editor/private.md",
        "see private/lesson.md",
        "see https://example.org/?file=data/cache/private.json",
        "see file:///Users/editor/lesson.txt",
        "see http://localhost/a",
    ],
)
def test_private_notes(dataset: Dataset, tmp_path: Path, note: str) -> None:
    dataset.sources[0].notes = note
    with pytest.raises(ValueError):
        build_dataset(dataset, tmp_path / "site")
