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

## Handtrap usage snapshots

The supplied broad checklist defines catalogue membership, not competitive relevance or universal automation. Resolve identities against Omega and review spelling aliases; cache text for network-free builds. Current local TCG Advanced restrictions determine eligibility independently of checklist markers and popularity.

`refresh-handtrap-usage` exhausts Yugiohmeta's public [`/api/v1/events`](https://www.yugiohmeta.com/api/v1/events?format=TCG&limit=1) query for TCG events from the active banlist's effective date through the refresh cutoff, inclusive (UTC). It then exhausts the [`/api/v1/top-decks`](https://www.yugiohmeta.com/api/v1/top-decks?event=6b05c000539550259d32b058&limit=1) query for those event IDs in batches, excluding OCG, Genesys, incomplete and flagged-illegal lists. The events endpoint accepts `date[$gte]` and `date[$lt]`; the decks endpoint accepts `event[$in]`. Both honor descending `_id` and an exclusive `_id[$lt]` cursor. In live probes the nested deck `event.date` filter did not return the known window's records; the importer does not use it or assumptions about deck `created` or `uploaded` timestamps. Each deck must refer to a queried TCG event with a matching event timestamp.

For this ranking, a **topping list** means a reported Top 8 finish in an event with a reported field larger than eight, not necessarily a playoff finish. Yugiohmeta labels its placement codes `3.5` as [3rd/4th Place](https://www.yugiohmeta.com/top-decks/christchurch-october-2025-regional/pure-fire-king/harri-jenkins/vLrKk/) and `8` as [Top 8](https://www.yugiohmeta.com/top-decks/nimes-september-2025-regional/jurrac/marwane-toury/Jh_H9/). Accept whole placements 1–8 and the verified shared 3rd/4th code; exclude deeper or unknown placements and fields that are missing or no larger than eight. Top 8 is a deliberately conservative cross-event cutoff: [Konami's North American Regional FAQ](https://www.yugioh-card.com/en/events/north-america-regional-faqs/) identifies Top 8 prizing and describes Regionals as Swiss, not an official Top 8 playoff. The cutoff does not attempt to reconstruct each event's actual top cut or invitations.

Deduplicate list IDs, sort by event timestamp descending and list ID descending, then take up to 100. Each distinct list votes once in Main and once in Side if it reports the card there, and at most once overall even if it appears in both. The ranking uses the overall count; matching counts sort alphabetically. Preserve list IDs, source URLs, retrieval time, banlist/date range and the actual sample size. Lists with unreported sideboards stay in the denominator and are disclosed as incomplete observation, not confirmed absences. This is a sample of published decklists, not all tournament entrants, a win rate or a draw probability.

The refresh is opt-in: up to 40 total requests with 100 rows per page and a 25-second per-request timeout. A repeated or invalid page, request-budget exhaustion before completion, or a network/parse failure leaves the last good snapshot untouched. A completed refresh with no qualifying lists removes the snapshot so the picker falls back to alphabetical order with no usage claim. A prior-format snapshot never orders the current picker; a same-format older snapshot remains dated. Rebuild to publish updated data or apply a new local effective banlist.

The checked-in October 19 format snapshot covers a refresh window through November 27, 2026. The feed returned 86 TCG events and 434 deck records after the feed-level deck filters; 410 lists qualified. The 100 selected lists span November 14–22; one has no reported sideboard.
