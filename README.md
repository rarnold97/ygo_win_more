# Yu-Gi-Oh! Tournament Field Guides

A local, source-linked **TCG Advanced-only** study site and reusable guide generator. The first guide covers Trif Gaming’s Medius / Elfnote / Ars Magna / Power Patron teaching, with independent tournament comparisons.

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

- 12 source-checked historical teaching routes, including explicitly labeled tactical bridges, with 8 interruption forks.
- Interactive card-art flow diagrams, phase selection, an accessible step list, local practice checkmarks, SVG exports with embedded artwork, and print/PDF views.
- Starter-copy and spare-card-aware hand matching. Selected deck prerequisites and hard-drawn Deck targets are checked; without a deck, matches are provisional. This is not a universal combo solver or duel simulator.
- Deck viewing, side-by-side copy comparison, YDK import/download and YDKE import/export. Unknown IDs survive imports, rather than being guessed.
- Three independently sourced tournament lists from Yugiohmeta, each a different variant, plus the user’s original sample. YGOPRODeck’s public tournament endpoint returned 403; the two-database evidence target is not met.
- XLSX/CSV generation and validated workbook reimport. Card/step/branch/source IDs are shared across the website and exports.
- Dated official Markdown banlist snapshots in [`data/TCG_banlists/`](data/TCG_banlists/). No banlist database.

### Important: historical teaching is not current legality

The guide snapshot is **October 28, 2026**, anchored to the list effective **October 19, 2026**. That list forbids Elfnote Tinia, Crystal Wing Synchro Dragon and F.A. Dawn Dragster. Affected routes are clearly labeled historical, and the current-recommendations view is intentionally empty. No replacement tournament deck is invented. Several published lists also produce restriction findings; a tournament database listing is not legality certification.

Source checking means comparing the authored summary with the cited transcript passages. It is not card-text certification, judge review, or a guarantee of winning. The current release summarizes selected lessons, not the entire course. See the [coverage manifest](data/guides/trif-coverage.json) and [evidence gaps](data/research/gaps.md). Going-second and some hand-trap material is strategic guidance, not a complete board-breaking solver. Master Duel and OCG are out of scope.

## Author and regenerate a guide

Canonical sources, cards, decks, and guides live in `data/`. Follow [`docs/content-authoring.md`](docs/content-authoring.md) for schemas, workbook fields, IDs, and review gates. To make another archetype, add its card/source records and a guide JSON; the same renderer and exports are used. Multiple guides appear in the guide selector. `tests/fixtures/other-guide.json` is a small independent renderer fixture, not real competitive advice.

```sh
uv run python -m yugioh_tools validate
uv run python -m yugioh_tools build
uv run python -m yugioh_tools import-workbook edited.xlsx --output reviewed-dataset.json
# Validate/build the reviewed whole-dataset export without touching canonical files:
uv run python -m yugioh_tools validate --dataset reviewed-dataset.json
uv run python -m yugioh_tools build --dataset reviewed-dataset.json
# A later analysis can explicitly select another official Markdown snapshot:
# uv run python -m yugioh_tools build --banlist data/TCG_banlists/YYYY-MM-DD.md
```

Run `npm run build` again in `web/` after content changes; TypeScript contracts are regenerated from Pydantic’s schema. `web/public/generated/combos.xlsx` contains Metadata, Cards, Sources, Decks, Guides, Combos, Steps, Branches, and Outcomes; matching CSVs are under `web/public/generated/csv/`. YDK/YDKE downloads are generated per reference deck.

`scripts/prepare_content.py` is the **explicit first-guide authoring/import recipe**, not the normal build and not an autonomous transcript understanding engine. It reads the supplied transcript, local Omega, and the three saved HTML caches to recreate the curated canonical files. Do not rerun it over manual content edits without reviewing the consequences. Normal builds need none of those source caches.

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

Full transcripts and raw tournament HTML are not bundled with the site. Retrieval dates, exact source URLs, local source paths and hashes remain in source records. Imported browser decks stay in memory and are not uploaded. Only practice checkmarks are persisted locally, versioned by guide content; clearing browser storage removes them.

Extracted card artwork remains third-party material. **Do not publish generated artwork without a rights review.** The site is an unofficial preparation tool, not affiliated with Konami and not an endorsement of electronic assistance during sanctioned matches. See [`docs/source-policy.md`](docs/source-policy.md).
