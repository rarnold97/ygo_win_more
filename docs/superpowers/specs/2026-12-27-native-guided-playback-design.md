# Native guided playback

## Intent and boundaries

Study a route or select a game in Win More, then follow it in a standalone MDPro3 window. The user chose guided playback. MDPro3 owns all board state, stepping, animation and playback controls. Browser responsibilities are selection, file input, guide content, diagrams, navigation and launch feedback. The local server accepts selections, checks inputs, retrieves files and starts the fork. No browser lesson engine or server duel session participates. Retain unrelated CLI, designer, validation and archival tools.

## Approaches

The user chose the existing local site server because it already has access to SQLite, local files and the installed fork. A custom URL scheme would support hosted pages but require OS registration and a separate file resolver. Hosted pages can explain how to open the local site. They never launch automatically.

## Proposed implementation

* Author one guided .ygolesson per route in data/guides/trif-medius.json, covering both Lucina routes through their respective endpoints. Use the existing MDPro3 ReplayLine presentation format with explicit piece moves, starting cards and step notes. Preserve source attribution, caveats and branch explanations. Show the main sequence and explain alternatives in notes and the diagram. Never claim engine validation. Keep separate related lessons such as Ash and Droll individually accessible in native MDPro3. Keep study drafts distinct from launchable guided files even though ReplayLine uses draft status.
* Prepare files and artwork offline using repository tooling. Cache complete lesson bytes and metadata including guide, combo, lesson ID, revision and digest in a dedicated table in the existing replay index.sqlite3. Refresh changed sources at indexing or site startup, support a filesystem fallback, and prevent stale mappings. Reuse the configured cache and existing MDPro3 replay and lesson package settings. Select the compatible build by file format.
* Use the local companion's origin and host checks and explicit POST launch. Resolve only known identifiers and revisions or an exact Toon recording, match and game. Never accept executable paths, arbitrary file paths or command arguments from a page. Verify file identity and availability before spawning a separate process with --lesson and --lesson-data. Report missing files, incompatible installations, busy state and launch errors in place. A page load never spawns a process.
* Replace the Toon demo and in-tab player with Open in MDPro3 for the selection. Preserve opponent and game selection and Duelingbook links. Reuse existing offline conversion tooling for raw recordings during preparation. When no prepared file exists, show the exact CLI import/conversion instruction for that selection. Never substitute another game or a demo.
* Replace embedded Watch and Practice sessions with native launch actions. Route old duel lesson navigation to the library. Put the library in the shared site shell with matching typography, color, cards and navigation. Search by title and show objective, availability and launch action per item. Separate study-only drafts. Distinguish loading, unavailable server, empty results and failed loads. Keep diagrams pannable with zoom and fit controls. Start near 110% centered on the entry node, including on narrow screens.

## Verification and builder discretion

Test every Medius route mapping and step sequence, cache refresh and retrieval, exact Toon game resolution, rejected requests, process arguments and failure states. Exercise navigation and launch controls in browser tests, check desktop and narrow layouts, and smoke-test actual native playback for both routes and an available replay. Identify unavailable fixtures explicitly. Builder chooses internal names, indexing implementation, styling details and final readable zoom. No new simulator, hosted launch protocol or rules certification is in scope.

## Scope decisions after repository review

* Use the installed fork's current representation for Xyz summons. Name Finite and Corruption as materials in the Photon Lord step and explain that attachment is text-only. Do not fake a move to the graveyard. No Unity rebuild is planned.
* File inputs select prepared files or supply data for existing offline tools. Raw Toon JSON requires CLI preparation before launch. Offer a copyable command with the selected URL and an input filename placeholder. Preserve browser selection of known games without parsing moves in the browser.
* Cover all Medius Combo Lab entries, including the Lucina opening and its Ash and Droll responses, as guided native playback. Keep the existing native catalog available. Unrelated browser-only scenarios may remain readable study entries until separately authored. A disabled action must explain what is missing.
