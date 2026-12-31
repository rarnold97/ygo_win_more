# Yu-Gi-Oh! Tournament Field Guides

A local, source-linked **TCG Advanced-only** study site and reusable guide generator. Search the library for Toon or Medius / Power Patron, or open the standalone Meta Counter Guide without selecting a deck.

## MDPro3 users must bring their own assets

For MDPro3 builds that use the Unity asset bundles, download your own copy from MoeNext GitLab. This project records the upstream revision as a Git submodule at `extern/mdpro3-assetbundles`. A normal clone skips the download. Allow approximately 29 GB for the existing checkout. The web guide can run without it. [Upstream asset bundles](https://code.moenext.com/sherry_chaos/mdpro3-assetbundles)

**Download over HTTPS.** The upstream project is public. From the Win More repository root, run the following commands. The explicit `--checkout` overrides the submodule’s `update = none` setting and fetches the revision pinned by your checkout.

```sh
git submodule update --init --checkout -- extern/mdpro3-assetbundles
git submodule status -- extern/mdpro3-assetbundles
```

A space before the commit hash means the checkout matches the pin. A leading `-` means initialization is pending. A leading `+` means the checked-out revision differs. Save any local asset changes before updating. Run the same update command after pulling a Win More revision that changes the pin.

**Use a MoeNext account for SSH.** Register on the MoeNext GitLab instance with a username, email and password, complete the verification requested by the site, and sign in. Add your **public** SSH key to your profile. [Create a MoeNext account](https://code.moenext.com/users/sign_up) · [Manage SSH keys](https://code.moenext.com/-/user_settings/ssh_keys)

For a fresh asset checkout over SSH, run the commands below from the Win More root. MoeNext uses `code.moenext.com` for its web interface and `git.moenext.com` for SSH. The URL override applies only to your local checkout.

```sh
git submodule init -- extern/mdpro3-assetbundles
git config --local submodule.extern/mdpro3-assetbundles.url git@git.moenext.com:sherry_chaos/mdpro3-assetbundles.git
git submodule update --checkout -- extern/mdpro3-assetbundles
git submodule status -- extern/mdpro3-assetbundles
```

## Start here

**[CLI user manual](docs/cli-user-manual.md)** · [First run](docs/cli-user-manual.md#first-run) · [Command reference](docs/cli-user-manual.md#command-reference) · [Troubleshooting](docs/cli-user-manual.md#troubleshooting)

Run `./winmore_cli` from the repository root with Node 24, npm and uv installed. The launcher installs missing web dependencies on first use. Choose **Open site**, **Open ygolesson**, **Open DB replay**, **Developer / Debug** or **Quit**. Type to narrow either library, or use Tab to complete a lesson path. The optional [read-only pgAdmin viewer](docs/cli-user-manual.md#database-inspector) requires Docker Compose.

See the [DuelingBook replay guide](db_replays/README.md) for recording formats, playback limits and capture details.

## Start the website manually for development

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

Open the local URL Vite prints. To produce a static site, provision the [calculator engine](#hypergeometric-calculator-engine) and [card assets](#hypergeometric-calculator-card-assets) below and run `npm run build` in `web/`; `web/dist/` is the output. `npm run preview` previews it. The static site must be served over HTTP at the host root, not opened as `file://`.

Normal content and frontend builds **do not fetch tournament sites, card APIs or images**. Initial dependency installation and the optional Playwright browser installation need network access. Artwork extraction reads local Omega bundles. Existing artwork is reused; missing images become named placeholders. There is no service worker or claim of offline browser caching.

## What is included

- Toon (December 19, 2026): eight checked Pure and Tri-Brigade routes, nine reference lists, variant comparisons and known-zone inclusion. Browsing all routes does not make a variant-specific route a match for another recognized reference list.
- Medius / Power Patron (October 28, 2026): two checked post-banlist routes, three tournament references and the original sample.
- Meta Counter Guide: dated editions, top finishes, matchup advice, hand-trap, board-breaker and side matrices. The first edition uses the latest 100 of 633 reported finishes through December 19, not a field census.
- Interactive card-art flow diagrams, phase selection, an accessible step list, local practice checkmarks, SVG exports with embedded artwork, and print/PDF views.
- Starter-copy and spare-card-aware hand matching. Selected deck prerequisites and hard-drawn Deck targets are checked; without a deck, matches are provisional. This is not a universal combo solver or duel simulator.
- Deck viewing, side-by-side copy comparison, YDK import/download and YDKE import/export. Unknown IDs survive imports, rather than being guessed.
- XLSX/CSV generation and validated workbook reimport. Card/step/branch/source IDs are shared across the website and exports.
- Dated official Markdown banlist snapshots in [`data/TCG_banlists/`](data/TCG_banlists/) and a local SQLite index. Choose [Developer / Debug → Update banlist](db_replays/README.md#update-the-tcg-banlist) to import a new Konami list.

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

Full transcripts and raw tournament HTML are not bundled with the site. The static build clears local source paths in its public copy for `content.json`, CSV and `combos.xlsx`, preserving source IDs, titles, URLs, dates and hashes. Citations without a URL display a source ID. The downloadable workbook reimports to the public dataset. Canonical source files and direct authoring workbook exports retain local paths; keep those private. Guide deck imports stay in memory. Browser storage holds practice checkmarks by guide version and the calculator’s current and previous drafts. Clearing site data removes them. Deck imports and calculations stay local.

Extracted card artwork remains third-party material. **Do not publish generated artwork without a rights review.** The site is an unofficial preparation tool, not affiliated with Konami and not an endorsement of electronic assistance during sanctioned matches. See [`docs/source-policy.md`](docs/source-policy.md).

## Local duel companion

The local duel companion describes three fixed Lucina training lessons: Medius, Ash Blossom, and Droll & Lock Bird. These are controlled training hands and opponent responses, not a reproduction of every sourced game, a full endboard, a universal combo solver, or certified rulings. Authored guides remain readable without the companion; static hosting cannot run engine-backed sessions.

Lesson discovery reports local source availability and rechecks it when starting a session. A detected database or WAL change invalidates an active session; retry the lesson list and start a new session after updates finish. An opaque or non-SQLite Omega database is reported as unreadable; retries cannot make an unsupported database compatible. The change guard uses filesystem metadata and is not a defense against deliberately restored metadata.

The default card source is [YGO Omega](https://omega.duelistsunite.org/download); follow its [installation guide](https://omega.duelistsunite.org/wiki/omega-install-guide), launch it and complete its initial update. On macOS the default card database is `/Applications/YGO Omega/YGO Omega.app/Contents/Files/Bundles/db`. For another installation, copy `config.example.json` to `config.local.json` and set `database` and `bundles` to your local paths. The duel adapter reads card data and text from SQLite in read-only mode; it does not use Omega's scripts. Omega artwork and other third-party assets are not redistributed; do not publish extracted assets without reviewing rights.

To select local Ignis databases instead, create `.cache/duel-provider.json` with `{"provider":"ignis","main":"/absolute/path/to/cards.cdb","release":"/absolute/path/to/release.cdb"}`. Paths may also be relative to the repository root and must resolve to distinct files. `{"provider":"omega"}` selects Omega explicitly; an absent selector defaults to Omega. Invalid selectors do not fall back. Both Ignis databases must be readable and contain compatible card and text tables. The adapter combines complete card definitions from either database, but rejects conflicting or incomplete definitions for required cards.

For the reviewed input pair, obtain `cards.cdb` and `release-betb.cdb` from the official [ProjectIgnis/BabelCDB repository](https://github.com/ProjectIgnis/BabelCDB/tree/816ab2181db0648482e90901ed74c1a5e43c30d6) at revision `816ab2181db0648482e90901ed74c1a5e43c30d6`. Before placing them in `.cache/duel-ignis/`, verify that this location and the selector are ignored (`git check-ignore .cache/duel-provider.json .cache/duel-ignis/cards.cdb .cache/duel-ignis/release-betb.cdb`). Verify the downloaded files and local copies with `shasum -a 256`: `cards.cdb` must be `5f140d33a3bdab654b7c8e9764d9c05e4eeba2aa51a692f823655e467edac5c8`; `release-betb.cdb` must be `939a33357d6d43e0c392a33df4e31034152a7bec09696041239cded0d8d8e3ae`. Stop on a mismatch, unexpected sidecars, or a location that is not ignored; do not commit or publish the databases. These are acquisition pins, not runtime hash pins: deliberate updates require renewed compatibility and recording verification.

A selectable source does not itself authorize recorded lessons: each recording must match its provider-specific gameplay fingerprint and the pinned setup, worker and scripts. Ignis requires a separately verified recording; do not copy or invent a digest to bypass that check. After changing source files or the selector, run the offline `--check` below, refresh the lesson list and start a new session. An unavailable or incompatible source must be repaired locally rather than worked around by switching silently.

The opt-in native duel setup requires macOS on Apple Silicon (arm64); this requirement does not apply to the static site. It downloads and builds pinned ocgcore, Lua and Project Ignis CardScripts sources, with revisions, hashes, build flags and license notices in [`native/duel/lock.json`](native/duel/lock.json). It needs network access, `clang++`, and the Python dependencies managed by uv; `--check` verifies the local bundle and database without fetching. See the lock file and source licenses before redistribution. From the repository root:

```sh
uv sync
uv run python scripts/setup_duel.py --fetch  # explicit network download and build
uv run python scripts/setup_duel.py --check  # offline verification
uv run python -m yugioh_tools build
npm --prefix web ci
npm --prefix web run build
uv run python -m yugioh_tools.duel
```

Open `http://127.0.0.1:8765` on the same machine and press Ctrl-C to stop. The host is intended for local use only, not exposure to a network or public deployment. It serves `web/dist/` and same-origin duel APIs; do not open the site as `file://`. The engine bundle lives under `.cache/duel/`; remove that directory manually if you want to discard the local build, then rerun `--fetch` to restore it. No runtime fetch is intended.

If a lesson reports incompatible, its pinned recording may no longer match the installed data or engine; run `--check`, verify the selected card source, and rebuild the pinned bundle if needed. Startup, restart, and seek have a 30-second deadline; other advances have a 5-second deadline. A timeout ends the affected session; start a new one. The engine-backed experience has bounded automation and fixed lesson coverage, and its results should not be treated as a substitute for official rulings. [Evidence and rule scope](docs/replay-evidence.md).

The dated handtrap catalogue text is cached in `data/handtraps/catalogue.json`.

Explicitly refresh reported Main/Side usage with:

```sh
uv run python -m yugioh_tools refresh-handtrap-usage
uv run python -m yugioh_tools build
```

The refresh exhausts a bounded Yugiohmeta event window before selecting up to 100 recent reported Top 8 TCG lists. An error preserves the last good file; a completed refresh with no qualifying lists uses the alphabetical catalogue. A new local banlist invalidates old-format rankings, and static deployments must be rebuilt to pick up either change. See the [handtrap ranking method](docs/source-policy.md#handtrap-usage-snapshots) for the cutoff, denominator and coverage limits.

For browser tests, install Chromium with `PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npx playwright install chromium` from `web/`. If port 4173 is occupied, set `REPLAY_TEST_PORT=4187` when running `npm run test:e2e`.

## MDPro3 lessons

The `#lesson-designer` exports drafts. The **Replays and lessons** home tile opens a searchable catalogue across guides on the local site; the catalogue also separates study-only drafts. The included Herald/Nibiru example runs separately in the native MDPro3 preview, as documented in the engine guide. Production playable publication awaits desktop validation. No `ygolesson` URL handler is shipped.

See the [interruption lesson guide](docs/interruption-lessons.md) and [MDPro3 engine guide](engine/mdpro3/README.md) for lesson setup. For the asset download and verification commands, see [MDPro3 users must bring their own assets](#mdpro3-users-must-bring-their-own-assets). The probability calculator reference is also skipped by default and can be initialized explicitly with `git submodule update --init --checkout extern/ygo-advanced-probability-calculator-web`.

For local native practice, set `YGOTOOLS_MDPRO3_ROOT` to the folder containing
`MDPro3.app`, `Data/script.zip`, `Data/locales/en-US/cards.cdb`, and `Art`.
The package must also contain `lesson-runtime-v2.txt` with exactly
`lesson-runtime-v2` followed by a newline; generate this marker only after verified staging of a compatible build. Older preview builds are incompatible.
Build the local site as described above, then run `uv run python -m yugioh_tools.duel`
and open `http://127.0.0.1:8765/#lesson-library`. Native lessons are launched
only when selected explicitly; draft lessons are available for review without
being treated as verified native exercises.

For guided routes and prepared replays, the local site prefers a compatible `/Volumes/OSCOO-MD200/Applications/MDPro3 Full Deck Studio` installation and falls back to `MDPro3 DuelingBook 3D`; set `MDPRO3_REPLAY_PLAYER` to select a compatible package explicitly. The CLI replay launcher has its own default.

Guided Medius routes and prepared DuelingBook games open in a standalone MDPro3 window when you select **Open in MDPro3**. Start the local site with `./winmore_cli site`; a static deployment cannot launch local files. The server resolves the selected lesson and revision locally, and never starts playback on page load. Guided lines are authored presentations, not engine-certified rulings. For an unprepared replay, use the conversion command shown on the page with the saved response JSON and `--art`, then refresh the catalogue. Playback needs the compatible replay player and prepared artwork; see the [CLI manual](docs/cli-user-manual.md) for setup and conversion.

To edit a lesson locally, open `http://127.0.0.1:8765/#lesson-designer` and use **Open lesson** to load a `.ygolesson`, including the examples in `engine/mdpro3/examples/designer/`. **Check & export** checks a completed lesson before export; saving a partial draft leaves it unverified for review. New exports are checked against the repository's October 2026 TCG restrictions. The included Herald historical example contains a forbidden card under those restrictions. Validation covers mapped effects and summon prompts; it does not certify every effect or replace official rulings. In the Ash example, press **V** to switch variants.

To stage the native validator into an existing package, provide absolute or relative paths to the package, a built MDPro3 Unity project, and the Unity editor app used to build it:

```sh
engine/mdpro3/validator/build.sh /path/to/package /path/to/build-fork /path/to/Unity.app
YGOTOOLS_MDPRO3_ROOT=/path/to/package uv run python engine/mdpro3/validator/test.py
```

The validator copies its managed dependencies into the package and records the Unity installation path; rerun staging if Unity moves. The package must already include the native MDPro3 app and its data.

With the local server running at `http://127.0.0.1:8765` as described above, run the checked-lesson browser tests from `web/` after installing Chromium: `LESSON_NATIVE_URL=http://127.0.0.1:8765 PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npx playwright test e2e/checked-lessons.spec.ts`.

Each lesson starts with a 24-hour countdown. Verified lessons match the local native
manifest; partial drafts remain available for review and are not launchable.

Native readiness also requires a matching `data/practice/validation/<id>/<revision>.json`
record for the lesson SHA, runtime, Unity version, tested variants and outcomes.
The listed artwork files must exist in the package before launch.

### Hypergeometric Calculator sessions

Choose **Hypergeometric Calculator** on the Playbook library page or visit
`#calculator`. The editor autosaves the current and previous drafts together in
local storage. **Recover previous** swaps them. If storage runs out, download
your current workspace before closing the tab. Undo and redo history lasts
until a refresh or replacement.

**Sessions** accepts workspace or reference calculator JSON up to 2 MiB.
A workspace file keeps physical copies, passcodes, sections, authored rules,
effects, priorities, settings and comparison pins. Reference import runs the
upstream migration and validation code locally. Reference export uses its
Main Deck format. It omits Extra and Side copies, physical order, artwork
passcodes, pins and site-specific work and storage settings.

**Create share link** puts a compressed copy of the current workspace in
`#calculator/share/<payload>`. Choose **Copy link** to copy it. Its contents
are readable by anyone who receives it. The browser does not send the fragment
in HTTP requests. A link can contain up to 16,384 encoded characters and must
decompress to at most 2 MiB. Use **Download workspace** for longer links.
Neither sharing nor downloading includes your previous draft.

### Hypergeometric Calculator engine

Calculator development, Playwright tests and static releases use the .NET 10 SDK
(tested with 10.0.405), Git, tar, Node and npm. The first publish restores NuGet
packages, including CardProbability.Engine 1.1.0. The browser runs WebAssembly
locally and needs no SDK. To prepare a clean checkout from the repository root,
explicitly override the calculator submodule's `update = none` setting.

```sh
git submodule update --init --checkout -- extern/ygo-advanced-probability-calculator-web
cd web
npm ci
npm run calculator:engine
npm run test:e2e -- calculator-engine.spec.ts
```

Run the engine step for calculator development. It verifies commit `be0088a303abca2df5b4478fb63b1957c10c9447`,
publishes a temporary Git archive with the site bridge and replaces the ignored
`web/public/calculator-engine/` directory. The bridge keeps the reference SDK
project and engine package, updates the WebAssembly host dependency to 10.0.16,
and disables AOT and trimming so the session converters work without additional
workloads. The versioned output includes the shared MIT notice for the reference
and engine. No upstream working files are changed.

Run `npm run calculator:engine` to force a rebuild after changing the SDK. Update both the
gitlink and revision check together. Deploy the whole directory with the site,
serve `.wasm` as `application/wasm`, and revalidate `calculator-worker.js` and
`calculator-engine/runtime.js` on each load. The revision and runtime hash in
the remaining paths allow long-lived caching. Reload any open calculator tab
after deploying a new build.

### Hypergeometric Calculator card assets

Use Node 24, uv, ImageMagick 7, a local MDPro3 English SQLite card catalogue, and
local YGO Omega illustration bundles to build the searchable card index and
full-face images. Generate the site content first so the asset check can read
`web/public/generated/content.json`. The default bundle directory is configured
by `config.local.json` or `config.example.json`. Set `MDPRO_CARD_DB` to the
absolute path of a current `cards.cdb` if your MDPro3 catalogue lives elsewhere.
The card catalogue needs metadata for the editions in the current guide lists.

Set `CALCULATOR_TEMPLATE` and `CALCULATOR_FONTS` to the absolute paths of the
S10 Proxy Template DX PSD and its font pack if they live outside the default
`card_templates/` directory. The generator prefers passcode-named full faces
from `CALCULATOR_SCANS_DIR` and `web/public/local-study/{scans,faces}`.
`CALCULATOR_ILLUSTRATIONS_DIR` can point to additional passcode-named artwork.
Provisioning the template, fonts, scans, and illustrations is local to the
build machine.

From `web/`, run `npm run calculator:assets`. The generator caches renders by
input content and writes the distributable package to
`.cache/calculator-assets/package-v1` at the repository root. It checks that
every distinct passcode in every Main, Extra and Side guide list has a face and
lists uncovered passcodes with their decks and sections. Detailed render
diagnostics are in `.cache/calculator-assets/render-report.json`.

To verify and publish an existing package, run
`CALCULATOR_ASSETS_DIR=/absolute/path/to/package-v1 npm run calculator:assets`
from `web/`. The importer verifies package version, file checksums, and the pinned
reference catalogue. It checks coverage against the current guide lists before
publishing to
`web/public/calculator-assets/`. Serve that directory with the site. Runtime
catalogue and images are loaded on demand. Vite development can start without
the package. When `CALCULATOR_ASSETS_DIR` is set, the dev hook imports it.

Run `node --test scripts/calculator-assets.test.mjs` from `web/` to test with
a portable fixture built from a tiny image and simulated cards. The fixture
exercises package validation without local card assets.

### Calculator release checks

From `web/`, `npm run build` runs `npm run calculator:prepare` automatically.
This reuses the published worker when its build inputs and output hashes match.
For card assets it prefers `CALCULATOR_ASSETS_DIR`, then
`.cache/calculator-assets/package-v1` in the repository, and otherwise generates
the package from local inputs. Every build checks the package against the
current guides. Run `npm run calculator:assets` without the environment variable
to regenerate a stale local package after changing card data or artwork.
Ordinary development of unrelated pages requires neither package.

With site content, the submodule, SDK, portable card package and Chromium
prepared, run these checks from `web/`.

```sh
npm test -- --run
node --test scripts/calculator-assets.test.mjs
npm run build
npm run test:e2e
CALCULATOR_PREVIEW=1 npm run test:e2e -- calculator
```

The preview check serves the built files in `dist/`. Set `REPLAY_TEST_PORT`
to choose a different port.
