# Source, refresh and publication policy

## Scope

Only TCG Advanced is supported in this release. Pydantic rejects Master Duel, OCG and Traditional guide/deck formats. The official banlist snapshot retains all published table columns for fidelity, but all restriction checks use Advanced only. No banlist database or automatic live-list refresh exists.

The guide’s analysis date is frozen to 2026-10-28. Newly collected source metadata records its actual retrieval date; a later retrieval does not change the event date or widen the chosen cohort. The initial list snapshot was retrieved in the previous October 28 session; tournament HTML and local catalog were researched November 2.

## Refreshing banlists

Store each official snapshot as `data/TCG_banlists/YYYY-MM-DD.md`, with source URL, effective date, retrieval date, source hash, complete published columns and explicit per-card delayed-effective notes. Never overwrite historical snapshots. See the authoring contract for supported note syntax. Perfectron Hydradrive Dragon’s published change does not apply until 2026-11-11; prior restriction and October availability are not inferred from that future row.

A newer snapshot needs an explicit guide analysis-date/banlist update and revalidation; merely downloading a file does not certify old combos. The CLI uses the approved October snapshot by default. Select a new Markdown file with `--banlist PATH`; update `Guide.banlist` and `Guide.as_of` together. Validation rejects a guide whose snapshot identity or effective date does not match. Review the official TCG text and release availability separately: absence from the restricted list does not prove legality.

## Research sources

Use documented/public APIs or rendered public HTML, with polite bounded retrievals and source snapshots where permitted. Do not bypass rate limits, authentication, paywalls, or bot challenges. YGOPRODeck’s tournament data endpoint denied access (403); this is an evidence gap, not an excuse to invent samples. Manual sourced YDK/YDKE imports can supply inaccessible records.

Deduplication combines event, player, date, format, variant and each section’s multiset, retaining source provenance. Unknown event/player/date records are not silently assumed to be mirrors. Inclusion rate is decks containing a card divided by the unique selected cohort; copy distribution is a different statistic. Do not combine variants or formats, conflate provider-wide figures with a local sample, or call top-list usage a win rate. The three current tournament lists occupy three n=1 variant cohorts, which are far too small for meta conclusions. The user sample is not tournament evidence.

## Teaching provenance

Citations identify the supplied transcript’s hash and line ranges. Original summaries preserve the intent without republishing the full course. Historical routes retain their Forbidden-card warnings. Source-checked is not card-text-checked or judge-certified. Known missing visuals, unsupported exact board states, and unretrieved replays remain unknown. Do not reuse a route’s final board after taking a conditional fallback unless another authored continuation explicitly establishes it.

## Privacy and assets

Normal builds read canonical local JSON and Markdown only. They never send transcripts, imported decks, or local database contents to an AI service. Browser imports stay in memory. Practice progress uses local storage and content-version keys, with denied-storage fallback.

The Omega installation is read-only. Extract only needed local artwork; do not hotlink external image services or fetch images on errors. Card names and artwork remain the property of their respective owners; the external probability calculator’s MIT license does not grant card-art rights. Review asset rights and source metadata before publishing `web/dist/`. No deployment, paid service, API key, or secret is required for local use.
