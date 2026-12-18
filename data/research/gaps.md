# Evidence coverage — TCG Advanced only

Guide snapshot: 2026-10-28; research retrieved 2026-11-02; requested event window 2026-10-19 through 2026-10-28.

## Retrieved and resolved

Yugiohmeta public HTML exposes card-name links and copy-count image labels, even though Markdown extraction omits the images. Three records were parsed without private APIs, all names matched exactly against the TCG portion of Omega, and Main/Extra/Side totals matched the pages:

| Player | Event date | Variant (provider label) | Main / Extra / Side |
| --- | --- | --- | --- |
| Lou Orem | 2026-10-25 | Artmage | 43 / 15 / 15 |
| Hank Henning | 2026-10-25 | Power Patron Elfnote | 45 / 15 / 15 |
| Alexander Martinez | 2026-10-25 | Elfnote | 40 / 15 / 15 |

Canonical source records retain event URLs, retrieval dates and raw-page hashes. Cached HTML is local/ignored, not bundled with the website. Published results are not legality certification: the current list conflicts with some published cards. Legality findings remain visible beside each deck; these samples are not endorsements of a tournament-legal build.

## Access gap

YGOPRODeck tournament page was accessible, but its own public `/api/tournament/getTournaments.php?archetype=Power%20Patron` endpoint returned HTTP 403 during this session. No challenge bypass attempted. Therefore **three lists, one tournament database**, not the desired two-database corroboration. A sourced YDK/YDKE import can add evidence later. No lists were invented to meet the target.

## Statistics limitations

The three variants are separate cohorts (n=1 each), never a combined usage percentage. The user sample is not a tournament record and is excluded. An inclusion percentage from one list means only that list contains the card; it is not meta popularity, success probability, or a ratio recommendation. Provider-wide top-deck counts were observed but not used as card usage because their filtering/denominator differs. No Master Duel or OCG data is used.

Omega includes Rush Duel cards with duplicate names: name resolution must filter to the TCG flag rather than select the last duplicate name (Super Polymerization provided the observed counterexample). Simulator TCG flags do not establish release-date availability.

## Teaching coverage

Twelve distinct source-supported teaching routes include full lines and explicitly labeled tactical bridges. They are **historical/unverified**, not twelve current-legal competitive lines. Per-lesson coverage is in `data/guides/trif-coverage.json`; cited passages were checked, not every assertion in all 50 lessons. Replays and video-only context are unavailable. No exact Trif 41-card list is reconstructed from an incomplete text decklist; the user's sample is not relabeled as his list. Further work: official rulings/card-release checks and a separately approved current-legal build.

## Post-banlist lesson integration

Lessons 49–58 are summarized with local transcript citations. The Lucina and Medius demonstrations reference earlier sequences and do not independently establish every step, cost, and endpoint. The Riser/Diabell halfboard begins from an assumed state. The active library now includes the checked Lucina opening and a longer, uninterrupted Lucina-to-Number-90 route from the supplied post-banlist YouTube transcript and Lesson 54. They share a starter; only the opening has an interactive replay. The longer route specifies legal material choices where the narration refers to the screen. The later full board, Medius-only demonstration and conditional Nibiru recovery remain strategy notes rather than guaranteed endpoints. The announced regional results and exact Orlando list are not supplied.
