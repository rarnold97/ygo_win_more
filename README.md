# Yu-Gi-Oh! Tournament Field Guides

A local, source-linked **TCG Advanced-only** study site and reusable guide generator. Search the library for Toon or Medius / Power Patron, or open the standalone Meta Counter Guide without selecting a deck.

## Start the website

Requirements: Python 3.12+ managed by [uv](https://docs.astral.sh/uv/), Node 22.12+ and npm. Commands below start in this repository’s root.

```sh
uv sync
uv run python -m yugioh_tools build
# Optional: extract only the needed artwork from your local Omega installation.
uv run python -m yugioh_tools extract-art
```

Then, in `web/`:

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. To produce a static site, run `npm run build` in `web/`; `web/dist/` is the output. `npm run preview` previews it. The static site must be served over HTTP at the host root, not opened as `file://`.

Normal content and frontend builds **do not fetch tournament sites, card APIs or images**. Initial dependency installation and the optional Playwright browser installation need network access. Artwork extraction reads local Omega bundles. Existing artwork is reused; missing images become named placeholders. There is no service worker or claim of offline browser caching.

## What is included

- Toon (December 19, 2026): eight checked Pure and Tri-Brigade routes, nine reference lists, variant comparisons and known-zone inclusion. Browsing all routes does not make a variant-specific route a match for another recognized reference list.
- Medius / Power Patron (October 28, 2026): two checked post-banlist routes, three tournament references and the original sample.
- Meta Counter Guide: dated editions, top finishes, matchup advice, hand-trap, board-breaker and side matrices. The first edition uses the latest 100 of 633 reported finishes through December 19, not a field census.
- Interactive card-art flow diagrams, phase selection, an accessible step list, local practice checkmarks, SVG exports with embedded artwork, and print/PDF views.
- Starter-copy and spare-card-aware hand matching. Selected deck prerequisites and hard-drawn Deck targets are checked; without a deck, matches are provisional. This is not a universal combo solver or duel simulator.
- Deck viewing, side-by-side copy comparison, YDK import/download and YDKE import/export. Unknown IDs survive imports, rather than being guessed.
- XLSX/CSV generation and validated workbook reimport. Card/step/branch/source IDs are shared across the website and exports.
- Dated official Markdown banlist snapshots in [`data/TCG_banlists/`](data/TCG_banlists/). No banlist database.

### Important: historical teaching is not current legality

The included playbooks use the October 19, 2026 Advanced list. “Current” routes refer to each guide’s own cutoff, not today's legality. Elfnote Tinia, Crystal Wing Synchro Dragon and F.A. Dawn Dragster are forbidden under that list. Historical lists can still produce findings. Tournament observations are not legality certificates; regional release evidence may be incomplete.

Source checking means comparing the authored summary with the cited transcript passages. It is not card-text certification, judge review, or a guarantee of winning. The current release summarizes selected lessons, not the entire course. See the [coverage manifest](data/guides/trif-coverage.json) and [evidence gaps](data/research/gaps.md). Going-second and some hand-trap material is strategic guidance, not a complete board-breaking solver. Master Duel and OCG are out of scope.

## Author and regenerate a guide

Canonical sources, cards, decks, and guides live in `data/`. Follow [`docs/content-authoring.md`](docs/content-authoring.md) for schemas, workbook fields, IDs, and review gates. To make another archetype, add its card/source records and a guide JSON; the same renderer and exports are used. Multiple guides appear in the library. `tests/fixtures/other-guide.json` is a small independent renderer fixture, not real competitive advice.

```sh
uv run python -m yugioh_tools validate
uv run python -m yugioh_tools build
uv run python -m yugioh_tools import-workbook web/public/generated/combos.xlsx --output reviewed-dataset.json
# Validate/build the reviewed whole-dataset export without touching canonical files:
uv run python -m yugioh_tools validate --dataset reviewed-dataset.json --data data --with-evidence
uv run python -m yugioh_tools build --dataset reviewed-dataset.json --data data --with-evidence
# A later analysis can explicitly select another official Markdown snapshot:
# uv run python -m yugioh_tools build --banlist data/TCG_banlists/YYYY-MM-DD.md
```

For an edited copy, substitute its path in `import-workbook`. The combined public workbook omits private source paths and does not embed advice or release evidence. `--with-evidence` explicitly reads advice and releases from the compatible `--data` directory and checks their references against the imported dataset. Use the same reviewed data revision; missing or incompatible evidence fails validation. The preview includes referenced advice, not tournament samples, exclusions, replays or edition history. Omit the flag for independent datasets that require no external evidence. Run the normal build again to restore the complete site.

To preview a standalone dataset locally after `build --dataset`, run `npm run dev` in `web/` and open the displayed URL. Extra Deck cards without curated glossary notes remain visible with their original text and **Summary pending**. This preview does not relax release checks: add notes before running `npm run validate:glossary` or `npm run build` in `web/` for release.

Run `npm run build` again in `web/` after content changes; TypeScript contracts are regenerated from Pydantic’s schema. `web/public/generated/combos.xlsx` contains Metadata, Cards, Sources, Decks, Guides, Combos, Steps, Branches, and Outcomes; matching CSVs are under `web/public/generated/csv/`. YDK/YDKE downloads are generated per reference deck.

`scripts/prepare_content.py` is the **explicit first-guide authoring/import recipe**, not the normal build and not an autonomous transcript understanding engine. It reads the supplied transcript, local Omega, and the three saved HTML caches to recreate the curated canonical files. Do not rerun it over manual content edits without reviewing the consequences. Normal builds need none of those source caches.

## Read the counter guide

Open `/#meta/current` or the [first frozen edition](/#meta/2026-10-19--2026-12-20--r1) on the running site. Permanent links pin both the edition and optional matchup. The bars represent sampled top-eight finishes, not entrants or win rates. Expand parent exclusions, zone inclusion or tournament observations for the denominator and sources.

Use Tab and Enter on a hand-trap, board-breaker or side rating for its evidence; Escape returns to the cell. Scroll tables sideways on phones. Print includes the interaction notes and citations. Parent guidance is distinct from named variants; Unknown is not a negative recommendation. Compare with another release when available. Version 1 collects from the banlist effective date through the collection cutoff, inclusive. Releases under the same list therefore overlap even if the latest 100 finishes have completely changed. These comparisons show snapshots only, not numerical trends. Overlapping sampled UTC dates or finish IDs, incomplete samples and changes in rules, list, cohort, region, format or methods also suppress share differences. Missing parents are never treated as zero.

## Publish a TCG Advanced meta edition

1. Optional network refresh (requires configured local Omega database):
   `uv run python -m yugioh_tools refresh-tournaments --as-of 2026-12-19 --output data/cache/finishes.json`.
   Use the actual collection end for refresh and its attestation. Inspect coverage, exclusions, sources, classifications and completeness before promoting the full uncapped, deduplicated window to `data/research/finishes.json`. If refresh fails or looks partial, stop; keep the prior data and edition. Never promote raw pages.

   For statistics, reconcile the promoted count with the completed refresh and record any manual exclusions or adjustments in `data/research/gaps.md`. From the project root run `uv run python -c 'import hashlib,json,pathlib; raw: bytes = pathlib.Path("data/research/finishes.json").read_bytes(); print(len(json.loads(raw)), hashlib.sha256(raw).hexdigest())'`. After review, update `data/research/finishes-coverage.json` with the list `effective` date, exact `cutoff`, printed `count` and `sha256`, and `complete: true` only if all reviewed rows are accounted for. This attests to the promoted feed sample, not all tournament results or known Side decks. Known Advanced violations (including aliases and combined Main/Extra/Side limits at event date) are quarantined and logged. Reconcile exclusions before promotion: a count mismatch blocks publication. Never re-stamp a truncated file. Prepare and publish verify the bytes and observation count; use the corresponding reviewed pair for a different window. For advice only, omit the manifest and remove the input from the working dataset (or supply an empty array); never clear a live collection to bypass review.

   The collection end defaults to the editorial cutoff. To reuse an earlier collection, independently declare the exact `editorial_cutoff` and `collection_cutoff` pair in `data/research/meta-window.json`. The example uses Dec 20 editorial reviews and the Dec 19 collection, both under the Oct 19 banlist. Do not advance the manifest cutoff or backdate reviews. Event dates and tournament sources must fit the collection; advice and parent reviews must be known by the editorial cutoff. The candidate discloses any lag.

   Review `meta-rules.json` against the actual lists and Omega TCG passcodes, bump the rule version for changes, and update `meta-card-names.json` for newly observed IDs. Never change Playbook `engines.json` to populate rankings. `report` freezes the latest 100 eligible finishes after deduplication (UTC event time then ID descending), names, core evidence and list inclusion by known zone. Use `report.parents`, not observation-level Playbook labels. Rank by finishes, first places, then stable ID ascending. Unknowns and parents below ten remain in the denominator. Compare method, cohort, rules version/digest, region, list and windows before displaying trends; overlapping samples are not independent.
2. Check the dated Markdown list, cards, sources, releases, matchup scopes and reviewed advice in `data/` and `data/research/`. Prepare offline:
   `uv run python -m yugioh_tools prepare-meta --as-of 2026-12-20 --output data/cache/meta-candidate.json`.
   This replaces the ignored working request, not history.
3. Review the entire `candidate` including card legality, timing, attribution, retrieval dates, observations, counts and gaps. Do not edit `candidate` or its `digest`; fix inputs and prepare again if needed. Set top-level `changes` to a public summary and replace `review` with e.g.
   `{"reviewer":"Editor","checked":"2026-12-20","citations":["toon-trif-40"],"reason":"Checked Veiler timing, sources and sample coverage."}`
   using the actual reviewer, date (cutoff through publication UTC), frozen citation IDs and findings. No paths or private material. For an advice-only first release explicitly document unavailable statistics and why. An empty sample cannot replace statistical coverage.
4. For a new cutoff use `kind: "release"`, `revision: 1`, `previous_id: null`. For retrospective evidence prepare the historical cutoff, use `kind: "backfill"` with revision 1 and null predecessor, and label the retrospective work. To correct either, prepare the same cutoff, set `kind: "correction"`, increase the numeric revision, set `previous_id` to the last ID for that cutoff (e.g. `2026-10-19--2026-12-20--r1`) and describe the fix. Repeat sign-off and the following commands for each publication. Backfills and their corrections never become current.
5. Explicitly append locally: `uv run python -m yugioh_tools publish-meta data/cache/meta-candidate.json`. Keep `data/meta/editions/` intact; never edit or overwrite an edition. Then `uv run python -m yugioh_tools build`. Builds copy verified archive bytes and generate `meta/index.json` under the site output; neither build nor validate publishes. A newer effective list marks the last release stale until reviewed replacement. Standalone `--dataset` builds have empty history.

## Omega configuration

The adapter uses SQLite read-only mode and decodes only requested Texture2D images from Unity bundles. Copy `config.example.json` to `config.local.json` for another installation, or pass `--config PATH` to `extract-art`. Configuration is validated with Pydantic. Details and asset rights caveats are in [`docs/omega-assets.md`](docs/omega-assets.md).

The card catalog is limited to this dataset’s cards, not Omega’s entire database. TCG card metadata is selected using the local database’s TCG flag. This prevents a same-named Rush Duel card from replacing a TCG card; the flag is still not proof of release-date legality.

## Verify

From the root:

```sh
uv run pytest -q
uv run ruff check src tests scripts --select F,ANN
uv run python -m yugioh_tools validate
uv run python -m yugioh_tools build
```

From `web/`:

```sh
npm test -- --run
npm run build
# A one-time download; the environment variable keeps the browser in this project.
PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npm run test:e2e
npm audit
```

Playwright starts/stops its own bounded test server. It needs loopback networking permissions. Tests cover codec parity, graph integrity, dated restrictions, workbook fidelity, source deduplication, hand requirements, mobile layout, card details, SVG downloads, storage failures and another archetype. Software tests do not prove gameplay legality.

ELK’s automatically laid-out graph engine is lazy-loaded and currently produces a large-chunk build warning; the main app is separately bundled. No production dependency vulnerabilities were reported in the latest validation (run `npm audit` for a fresh result).

## Sources, privacy and publishing

Full transcripts and raw tournament HTML are not bundled with the site. The static build clears local source paths in its public copy for `content.json`, CSV and `combos.xlsx`, preserving source IDs, titles, URLs, dates and hashes. Citations without a URL display a source ID. The downloadable workbook reimports to the public dataset. Canonical source files and direct authoring workbook exports retain local paths; keep those private. Imported browser decks stay in memory and are not uploaded. Only practice checkmarks are persisted locally, versioned by guide content; clearing browser storage removes them.

Extracted card artwork remains third-party material. **Do not publish generated artwork without a rights review.** The site is an unofficial preparation tool, not affiliated with Konami and not an endorsement of electronic assistance during sanctioned matches. See [`docs/source-policy.md`](docs/source-policy.md).

## Interactive combo replays

The Combo lab now offers **Watch**, **Practice**, and **Play through handtraps** for annotated combos. The first tutorial is the bounded post-banlist **Lucina alone → Theorealized Medius** opening; it is not a full endboard or a promised handtrap recovery. [Evidence and rule scope](docs/replay-evidence.md).

- Watch: play/pause, previous/next action, restart and seek. Select a visible card for its text. Hand and pile viewers use locally extracted Omega art, with named fallbacks.
- Practice: select a card and attempt its authored action, use the optional next-action hint, or experiment with manual board edits. A legal off-line play is not automatically a tutorial mistake. Checkpoints compare required cards/resources/effect facts rather than every pictured slot.
- **Undo move** restores one action; **Return to last matched step** restores the learner's actual last checkpoint, including both hands and pending effects.
- Choose up to five opponent handtraps, within active TCG limits. **Opponent plays handtrap** opens the remaining-hand selector at a response window. Add responses, then **Resolve**; no new responses during chain resolution. Ash/Droll search interactions are automated. Other interactions are explicitly manual and are not certified rulings.

Build content before the frontend as usual. Artwork is local-only and generated by `uv run python -m yugioh_tools extract-art` (now including the catalogue). Normal builds do not require Omega or network access. The dated catalogue text is cached in `data/handtraps/catalogue.json`.

Explicitly refresh reported Main/Side usage with:

```sh
uv run python -m yugioh_tools refresh-handtrap-usage
uv run python -m yugioh_tools build
```

The refresh exhausts a bounded Yugiohmeta event window before selecting up to 100 recent reported Top 8 TCG lists. An error preserves the last good file; a completed refresh with no qualifying lists uses the alphabetical catalogue. A new local banlist invalidates old-format rankings, and static deployments must be rebuilt to pick up either change. See the [handtrap ranking method](docs/source-policy.md#handtrap-usage-snapshots) for the cutoff, denominator and coverage limits.

For browser tests, install Chromium with `PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npx playwright install chromium` from `web/`. If port 4173 is occupied, set `REPLAY_TEST_PORT=4187` when running `npm run test:e2e`.
