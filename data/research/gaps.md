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

## Tournament refresh — retrieved 2026-12-19, separate from Medius

**Window: 2026-10-19 through 2026-12-19 inclusive, UTC event dates.** On December 19 the [Konami NA index](https://www.yugioh-card.com/en/limited/) linked the [October 19 list](https://www.yugioh-card.com/en/limited/list_2026-10-19/), updated/effective October 19 after September 21. The November 11 Perfectron Hydradrive Dragon change is not another list. No later effective list was identified there. December 19 is the research cutoff, not a claim of complete reporting through midnight. The local Trif Toon course mentions upcoming November 26 and December 3 events; Yaccine's timestamped combo discussion cautions about Kitt prerequisites. Neither proves tournament results or a new list date.

The public Yugiohmeta [events](https://www.yugiohmeta.com/api/v1/events) and [top-decks](https://www.yugiohmeta.com/api/v1/top-decks) feeds yielded 129 TCG events and 743 lists after explicit false OCG/Genesys/incomplete/illegal filters. Advanced scope uses the reported [WCQ Regional](https://www.yugioh-card.com/en/events/north-america-regional-faqs/) and [YCS](https://www.yugioh-card.com/en/events/ycs-faqs/) categories plus those flags, not TCG alone or independent judge verification. Used event timestamps, not upload dates or season names. Six events had no returned lists. Excluded 106 deeper placements, leaving 637 reported top eights (including 3.5) in fields over eight. Quarantined both versions for Arber Kodra at Milan November 8 and Pablo Garcia Herrero at Madrid November 7 (conflicting placements). **633 finishes from 123 events**, October 24–December 13; no confirmed mirrors. These are published finishes, not field share or win rate.

`finishes.json` is an uncapped array. Each source ID is `ygm-` plus list ID; title preserves the provider label, notes the event ID. SHA-256 covers sorted compact JSON (ASCII escapes, augmented with `queried_event` from events), not the linked HTML. TCG Omega exact-name lookup used [YGOPRODeck cardinfo](https://db.ygoprodeck.com/api-guide/) passcode checks for duplicate names and reviewed spelling variants. No unresolved names in the retained sample. Local event-date size and restriction checks returned no findings; this does not establish release availability, correct lists, or legality. Main/Extra n=633; Side/whole-list n=632. [Toronto Dracotail](https://www.yugiohmeta.com/top-decks/toronto-november-2026-regional/dracotail/kareem-sahib/sw81H/) returned `[]` but the public page showed only one Extra/Side region, no Side. Manually marked unknown on promotion; repeat this review on refresh. Do not export as complete.

**Toon:** 84 provider-labeled lists before placement filtering; 61 qualifying labels. Composition rules `2026-12-19.1` identify 62 cores from 38 events, all reporting Side. After review, 61 remain across 37 events: Tri-Brigade 22, Ryzeal 13, Combo/Blue-Eyes 3, Ars Magna 2, unresolved variant 21 (12 labeled Toon, 9 Angelechy Toon). No confirmed Pure, FTK or Yummy/Tri-Brigade under those rules. The extra match is [Benjamin Desbois](https://www.yugiohmeta.com/top-decks/australian-open-eumemmerring-2027/lunalight-tri-brigade/benjamin-desbois/Cn4Ye/), reported November 28, 2026: Funny Dark Rabbit and Perfect Toon World alongside Lunalight and Tri-Brigade. The engine mix makes variant attribution uncertain. Excluded by stable ID `ygm-6b0b03a09e8b7a3a8eee6504` in `study_exclusions.json` before counting rates, without changing the raw classification. Only 20 of the 61 are in the latest 100. In the Playbook classifier other parent signatures are not populated; 571 unresolved parents are not a ranking.

Access: the [New Haven Toon page](https://www.yugiohmeta.com/top-decks/new-haven-december-2026-regional/toon-tri-brigade/matthew-torokhov/peXcR/) exposed both regions. An automated Toronto detail request, Yugiohmeta cards lookup and [YGOPRODeck Toon tournament query](https://ygoprodeck.com/api/tournament/getTournaments.php?archetype=Toon) returned HTTP 403. No bypass or second tournament dataset. Public card metadata is not corroborating tournament evidence. No private pages, transcripts or artwork published.

### Toon guide checks — 2026-12-19 • TCG Advanced, October 19 list

Compared Main Deck multisets against the 61 retained Toon cores (including unresolved variants). No exact three-zone creator match. Lesson 51 Pure is the explicit creator override, not a residual category: [Diaz](https://www.yugiohmeta.com/top-decks/the-side-deck-november-15th-2026-remote-duel-regional/toon/brian-diaz/xs3eW/) (`ygm-6afc4b6d1cf1bef826658741`) replaces Map and Typhoon with Droll and Instant Fusion (38/40); [Sturmo](https://www.yugiohmeta.com/top-decks/lima-november-2026-regional/toon/santiago-sturmo/z7XBr/) (`ygm-6afbac889e8b7a3a8e29c4bc`) replaces Map and two Typhoon with Droll and two Spark (37/40). Both remain unassigned. [Gao at Duluth](https://www.yugiohmeta.com/top-decks/duluth-november-2026-regional/toon-tri-brigade/kevin-gao/LXhGD/) (`ygm-6afc4c0d9e8b7a3a8e32de7a`) matches lesson 17 at 45/45 Main, 14/15 Extra and 15/15 Side. Lesson 48 reaches 38/43 Main but the burn package is sided; lesson 50 reaches 40/60, not evidence of the full Yummy build. No inference about authorship or chronology.

Kept the four explicit three-zone blocks. Lessons 51–61 supersede early Pure skepticism; lesson 59 supports one Mage Main and two Side. No silent Integration/Exciton/Ophion edit from later discussion. Yaccine’s 10:23 Mage correction and 11:06–13:28 Siclavee/Controller requirement take precedence over shorthand; the 13:37–21:43 profile is provisional. Revive Nervall, not the already banished Fraktall. Bearbrumm starts consume two other hand cards. The checked lines make explicit legal choices where visuals are missing; they do not verify replay links, OCG rulings, FTK damage or continuations through interruption.

For 140 distinct list cards matched Omega passcodes to Konami English card records by name and dated English set printing. See `releases.json` → `sources.json` for individual records, printing codes and response digests. Availability is by that printing, not claimed first global release. Used November 13 for MAMS-EN039–045, not November 11 or an inferred pre-release date. These checks cover the nine examples, not release verification for the full tournament corpus. Missing local textures in this selection: Mistaken Arrest and Salamangreat Almiraj.


### Meta ranking review — 2026-12-20 (not a publication)

Zed coding agent checked `meta-rules.json` v2026-12-20.1 against the Omega TCG index and the linked Yugiohmeta lists in `finishes.json` (join sample ID → observation → citation). All 1,380 collection passcodes resolved; 747 distinct names occur in the capped report. These names are not release or legality evidence. The Oct 19–Dec 19 attestation is unchanged. Dec 20 board and parent reviews do **not** extend tournament coverage. The latest 100 cover Dec 6–13, 18 named events, all Side zones known; 533 older finishes are outside the cap. Event identity uses normalized name and UTC date, so aliases or same-day names can affect counts. No entrant denominator or conversion data.

Require all distinct Main signals and a matching candidate label. Medius support alone does not distinguish Elfnote from Artmage; require their separate named cards. For Toon, Funny Dark Rabbit + Perfect Toon World occur on six Toon lists and eight supported variants (five Ryzeal with Ice/Ext and Duo Drive, three Tri-Brigade with Kitt/Nervall/Fraktall and Ferrijit; lessons 46 and 17). Six more also have Opening to e4, Verdict, Problem and Strategy Score: no Angelechy/Toon priority. Study exclusions cannot receive a parent.

Of 100, 66 are in the top ten and 11 are identified below it. Withhold 23: 14 competing cores (six Angelechy Toon, four Magistus Fairy Tail, one each Angelechy Chaos Ritual, Ashtra Angelechy, Branded Chaos Ritual and Witchcrafter), three Ars Magna Chaos Ritual without a reviewed hybrid mapping, and six without a reviewed signature (two Dark Time Wizard, Pumpking Zombies, Mermail Atlantean, Power Patron, Zenet). This conservative vocabulary may undercount unsupported builds. Unresolved lists still contribute to sampled zone inclusion and top-finish denominators. The separate 61-list Toon study and uncapped observation rates are unchanged.

### First local counter edition — 2026-10-19--2026-12-20--r1

Zed coding agent reviewed 26 notes across six matchups on December 20, 2026. The December 19 collection is not a December 20 refresh. Four ranked parents have teaching coverage (Toon has separate Pure and Tri-Brigade entries). Artmage, Branded, Maliss, Sacred Beast, Radiant Typhoon and Raise Moon have no reviewed matrix advice. Medius / Power Patron is unranked teaching, not an Artmage rating. No trend baseline yet. Sources are the frozen creator lesson ranges, Konami card references and Yugiohmeta observations; creator publication dates are not inferred from retrieval. Inclusion does not certify legality or effectiveness, and unknown cells are not low-impact verdicts.
