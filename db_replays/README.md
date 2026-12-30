# YGO Win More launcher

See the [CLI user manual](../docs/cli-user-manual.md) for the complete menu, command reference, configuration and troubleshooting.

Run `./winmore_cli` in the repository root. Use Node 24, npm and uv. The launcher installs missing web dependencies on first use. Native playback requires a compatible MDPro3 package.

| Main menu | What happens |
| --- | --- |
| Open site | Builds the frontend, starts the local practice server and opens your browser. The server uses 127.0.0.1 on port 8765 or a free port if busy. Leave the terminal open. Ctrl+C stops this server and returns to the menu. |
| Open ygolesson | Search the practice collection, Herald example and exported lessons, or enter a file path. Lessons marked **Notes** open as study text because their steps remain unresolved. Other lessons are sent to MDPro3. |
| Open DB replay | Search saved replays, paste a DuelingBook URL, or open the batch converter. A matching exported lesson opens directly. Otherwise the launcher restores a SQL lesson, converts cached data or opens a WebKit window. Complete verification and wait for the SQL confirmation and playback prompt. |
| Developer / Debug | Inspect live or sample replay data, or update the TCG banlist from Konami. |
| Quit | Exit the launcher. |

Use ↑ and ↓ to move and Enter to select. Type words in any order to narrow results. Try `practice lucina` or `unchained 86919643`. Replay search combines the link list, SQLite index, raw cache and converted games. Indexed player names and cards are searchable when present. Index summaries alone require an online capture for 3D playback.

For a lesson path, start typing a relative path, absolute path or `~/` path without quotes. Tab completes the highlighted name. Only directories and .ygolesson files appear. Press Enter to open a file. The launcher validates its contents before opening. Set `YGOTOOLS_MDPRO3_ROOT` to the folder containing your lesson player. On this Mac the default is `/Volumes/OSCOO-MD200/Applications/MDPro3 Lesson Studio`. Use `MDPRO3_REPLAY_PLAYER` for DuelingBook playback.

```sh
./winmore_cli site
./winmore_cli lesson data/practice/lucina-ash.ygolesson
./winmore_cli db 'https://www.duelingbook.com/replay?id=1106521-87129184&match=2'
./winmore_cli tui --offline
```

## Update the TCG banlist

Choose **Developer / Debug → Update banlist** and paste the dated English TCG page from [Konami's list archive](https://www.yugioh-card.com/en/limited/). Press Enter on a blank line to go back. You can also run the importer directly.

```sh
./winmore_cli debug banlist 'https://www.yugioh-card.com/en/limited/list_2026-10-19/'
```

The importer checks the effective date, table headings, card names, both formats and delayed restrictions. A successful import writes `data/TCG_banlists/YYYY-MM-DD.md` for the deck and practice checks and updates the `banlists` and `restrictions` tables in `data/cache/banlists/index.sqlite3`. In `restrictions`, `list_date` identifies the release and `effective` is the date that card's restriction starts.

Future lists apply from their effective date. Earlier releases remain available. An identical import preserves the existing Markdown. A correction for the same date saves the previous file under `data/cache/banlists/` before replacing it. If validation fails, check the URL and the page format. The banlist importer requires no Docker services.

## Debugging the replay database

Start Docker Desktop or a Docker Engine with Compose. Choose **Developer / Debug** or run `./winmore_cli debug`. Choose **Back** to return to the main menu.

- **Open pgAdmin · live database** (`./winmore_cli debug db`) opens the [local viewer](http://127.0.0.1:8766/) for the existing app SQLite index. Use `--cache DIR` to select another cache folder.
- **Open pgAdmin · sample database** (`./winmore_cli debug sample`) opens an [isolated example](http://127.0.0.1:8767/) with 20 moves, including five opponent moves.

Expand **Servers → Win More (read only) → Databases → replays → Schemas → public → Views**. Right-click **moves** or **opponent_moves** and choose **View/Edit Data → All Rows**. The SQLite bind mounts are read-only, and pgAdmin connects through a private PostgreSQL adapter with SELECT-only access. See the [user manual](../docs/cli-user-manual.md#database-inspector) for example queries and stop commands.

## Batch conversion

The terminal progress bar tracks each selected replay through export and indexing. Successful URL conversions populate the live SQLite index, including `replay_urls` for the selected match and game. The built-in simulation skips live indexing. See the [CLI manual](../docs/cli-user-manual.md#batch-export) for retry and cache behavior.

Select **Open DB replay → Convert or export replays**, or run `./winmore_cli export`. For a first run, choose **Simulated Toon duel**, select **Lessons only** and press Enter to accept the output folder. This creates a 20-step example at `data/cache/duelingbook/lessons/db-demo-m1-g1.ygolesson`.

- Paste a replay URL, browse the Toon library or the recording cache, open a Markdown list or HTML file, or pair a saved response JSON with its URL.
- Use the arrow keys to move, Space to toggle a replay, **a** to toggle all and Enter to submit. The library shows the matchup, match, starting game and whether a response file exists. Ctrl+C exits.
- Choose lessons only, include artwork, or export and play. Enter paths without shell quotes. Complete verification in the replay window for missing recordings. The converter reads the response automatically. See the [step-by-step instructions](../docs/cli-user-manual.md#capture-and-verification). Use `./winmore_cli tui --offline` to prevent capture.
- On this Mac, double-click **Play Replay.command** to start the menu with export and playback preselected.

## Command line

```sh
./winmore_cli --help
./winmore_cli list
./winmore_cli list db_replays/sample_duelingbook_source_1.html
./winmore_cli --demo --out ./my-lessons

URL='https://www.duelingbook.com/replay?id=1106521-87129184&match=2'
./winmore_cli convert "$URL"
./winmore_cli convert --play "$URL"
./winmore_cli convert db_replays/toon_vs_meta.md
./winmore_cli convert --offline --cache ./recordings --out ./my-lessons "$URL"
./winmore_cli convert --json ./view-replay.json "$URL"
```

Quote URLs containing `&`. Pass several URLs or files in the same command to batch them. The `convert` word is optional. Paths are relative to the invoking directory. The existing `npm run lesson:duels -- ...` entry point from `web/` accepts the same arguments relative to `web/`.

The default cache holds one private `data/cache/duelingbook/<user>-<duel>.json` per recording. A URL selects one match from its requested game onward. Both selectors default to 1. The cache picker uses known library selectors and defaults to match 1 for other recordings. Paste the exact URL to select another match. Each game produces `db-<id>-m<match>-g<game>.ygolesson` under `<cache>/lessons/` or `--out DIR`. Overlapping selections write each game once. Repeating a conversion replaces the same output files.

The CLI reports steps, text-only events and inferred slots per file. If a recording fails, the CLI returns a nonzero status and keeps successful exports. A failed browser capture stops further captures in that batch. Cached responses are still processed. Playback starts only after a successful batch.

## Automatic import

On macOS, install Xcode Command Line Tools once. Playback prefers Full Deck Studio when installed and falls back to DuelingBook 3D. Complete verification in the replay window and wait for **Saved to SQL**. Each game is stored in `replay_lessons.payload` as a complete MDPro3 lesson. The terminal asks whether to play. Studio opens the first game in the same client.

For a Studio package with the native File menu, run `bash engine/mdpro3/window/stage-replay.sh "$PWD" "/path/to/Studio package"` from the repository root to point the package at this converter and cache.

## When a replay is missing

Saved HTML identifies a replay but contains no move log. If verification times out, open the URL in your browser with the Network panel open. Save the successful `view-replay` POST response body as JSON and use `--json FILE` with its URL. This reads the file directly. To reuse it offline, place it in the cache under the exact recording ID, for example `1106521-87129184.json`. The **cached** label indicates file presence. Conversion checks the contents.

## Artwork and 3D playback

Use uv and the local YGO Omega bundles for `--art`, which writes images into the output directory's `Art/` folder. Playback includes this step and requires the [replay-enabled MDPro3 build](../engine/mdpro3/README.md). Set `MDPRO3_REPLAY_PLAYER` to the directory containing `MDPro3.app` or pass `--player DIR` to select a package and play the first export.

```sh
export MDPRO3_REPLAY_PLAYER="/Volumes/OSCOO-MD200/Applications/MDPro3 Full Deck Studio"
DB="$MDPRO3_REPLAY_PLAYER/Data/locales/en-US/cards.cdb"
./winmore_cli --demo --play
./winmore_cli --demo --database "$DB" --art
"$MDPRO3_REPLAY_PLAYER/Lesson.command" /absolute/path/to/file.ygolesson
```

The path above is the default on this Mac. Playback uses the package's English database. For export, pass `--database FILE` to select an English cards.cdb. Otherwise the converter checks `MDPRO_CARD_DB`, the configured Omega database and the existing replay index. Use `MDPRO_CARD_DB="$DB" npm run dev` from `web/` to build the web index. The web library at `/#duelingbook` also accepts response JSON via import and offers **Download game … .ygolesson**. Reimport after a reload to restore field data.

The player starts paused. Click the indicated card in your hand or on the field when prompted. A different card holds the step. **Next** or **Right Arrow** advances any step, including opponent moves. **Space** toggles automatic playback and **R** restarts. Playback uses a fixed interval and waits for queued field animations.

## Fidelity and limits

This is guided playback of a recorded line. The converter writes a version 1 draft with `setup.rules` set to `duelingbook-replay-v1`. It never creates a verified recording or asks the rules engine to infer legal choices. DuelingBook's manual actions lack those decisions. The 3D player validates the linear graph and builds field messages from bounded card slots, zones, positions, turn, phase and LP data. It uses the linked seat where identified and otherwise the first player. The standard defaults are 8000 LP, 40 main and zero extra cards when counts are absent. The opening player hand uses known passcodes only. The simulation is in `simulated.json`.

Two-seat games support up to six opening cards per side and 512 retained steps per game. The converter follows instance IDs across known shuffles. It marks inferred slots and reports their count. Missing identities, unrecognized card names, unsupported mechanics and conflicting zone assignments can leave the field incomplete. Attack declarations, tokens, Xyz attachments, counters and effect resolution are examples of text-only steps. The player cannot branch or adjudicate a different line. Keep raw responses and lessons private. Chat is filtered and the opponent's opening hand is omitted, but a lesson can still contain the pilot's hand and source link.

## Investigation notes

The supplied HTML at lines 726–775, 1000–1060, 1485–1537 and 2608 shows the verified POST, seat selection, match boundaries, opening draws and IDs. The page references `duel.js?v=939`. Static REA evidence `ev_65e11067ae163fc1838d5f8231e6a17788e0870b3757ddb3d3f6da4e4f707517` covers both extracted scripts and that client file. The saved analysis is local at `data/cache/db-evidence.json`. In the client, `initDecks` assigns instance IDs from each seat's start and totals, `updateIDs` handles replacement IDs, and `duelResponse2` dispatches action strings. The slot fallback and fixed pacing are local design choices. Live verification stopped before a duel payload arrived. The automated fixtures exercise simulated events.

## Toon replay study

Open **Toon replays** in the guide sidebar or visit `/#duelingbook`. The library reads `toon_vs_meta.md` at build time. Import saved response JSON for offline timeline playback. Moves survive reloads in the same tab. Only **Open Duelingbook** visits the external player, where the site may require verification.

## Capture and compare

From `web/`, optionally run `npm run study:duels -- --capture`. Complete verification in the macOS replay window. It imports the response automatically. The collector visits each recording once and skips existing files on the next run. If you cancel, the report still covers saved responses. Alternatively, save each successful Network → `view-replay` response body in `data/cache/duelingbook/<user>-<duel>.json`. Keep these raw responses local because they may include chat or hidden information.

Run `npm run study:duels` to rebuild `data/cache/duelingbook/study.json` from saved files. In the guide select the recording JSON files together, excluding the report. The report contains move numbers, player sequences and links for recurring action pairs. Comparing pairs includes both players, so check the pilot and the opponent's responses before treating a line as a Toon combo.

## Evidence

The sample HTML files initialize different duel IDs on line 2608. Lines 726–775 request separate JSON after verification. Lines 1025–1060 distinguish matches (Back to RPS) from games (Begin next duel). The study view stops at the next match to avoid counting it twice. Playback in the local timeline uses a fixed step interval and shows original timestamps where available. The native player handles the board.

The viewing prompts come from `video_transcripts/toon/trif_gaming_toon_master_class.md`, lessons 17, 26 and 40–43. The link list also appears in lesson 63. The prompts are hypotheses to check. Before adding a combo to the guide, record the source URL, game, turn, move numbers, starter, opposing action, continuation and observed result. A declaration alone cannot establish resolution.
