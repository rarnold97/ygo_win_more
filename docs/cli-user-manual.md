# YGO Win More CLI user manual

Run **`./winmore_cli`** from the repository root to open the terminal menu. The same launcher accepts direct commands for repeat tasks. Use **`./winmore_cli --help`** for a short reference.

[First run](#first-run) · [Menu and keyboard](#menu-and-keyboard) · [Local site](#local-site) · [Lessons](#lessons) · [DuelingBook](#duelingbook) · [Batch export](#batch-export) · [Banlist updates](#banlist-updates) · [Card database updates](#card-database-updates) · [Database inspector](#database-inspector) · [Command reference](#command-reference) · [Configuration](#configuration) · [Troubleshooting](#troubleshooting)

## First run

Use a terminal in the folder containing `winmore_cli`, `web/` and `pyproject.toml`. Examples use Bash or Zsh. Native playback instructions are for macOS.

| What you want to do | What you need |
| --- | --- |
| Open the menu, search or run the demo | Node.js 24 and npm. The launcher installs missing web dependencies on first use. |
| Convert replay URLs, host the site, update banlists or run Python tools | [uv](https://docs.astral.sh/uv/) to manage Python 3.12+ and project dependencies |
| Capture a new DuelingBook recording | Internet access, macOS and Xcode Command Line Tools (for the WebKit window). |
| Play a lesson in 3D | A compatible [MDPro3 package](../engine/mdpro3/README.md). Conversion with artwork also needs uv and local [Omega assets](omega-assets.md). |
| Inspect replay data in a browser | uv and a running Docker Engine with Compose, such as Docker Desktop |

Dependency installation may need internet access even when you choose an offline recording. Check your tools with `node --version`, `npm --version` and `uv --version`. Docker is optional for all features except the two replay inspectors.

### Try the 20-step demo

1. Run `./winmore_cli`.
2. Choose **Open DB replay → Convert or export replays → Simulated Toon duel · offline**.
3. Choose **Lessons only** and press Enter to accept the destination.
4. Look for the step count and the path ending in `db-demo-m1-g1.ygolesson`. Choose **No** when asked whether to convert another replay.

The equivalent commands below create the lesson and show how to open it later. The second command requires the replay player.

```sh
./winmore_cli --demo
./winmore_cli lesson data/cache/duelingbook/lessons/db-demo-m1-g1.ygolesson
```

This is a simulated recording. You can complete the first command without signing in to DuelingBook or installing the player.

## Menu and keyboard

```text
Open site
Open ygolesson
  Search stored lessons
  Enter a .ygolesson path
Open DB replay
  Search stored replays
  Paste a DuelingBook link
  Convert or export replays
Developer / Debug
  Open pgAdmin · live database
  Update banlist
  Update card database
    Native MDPro3
    YGO Omega
    Back
  Open pgAdmin · sample database
Quit
```

| Key | Action |
| --- | --- |
| ↑ / ↓ and Enter | Highlight and choose an item |
| Type in a search field | Narrow the list immediately. Every word must match, in any order. Matching ignores case. |
| Tab in the lesson path field | Complete the highlighted directory or file |
| Space in a batch checklist | Toggle the highlighted replay |
| A / I in a batch checklist | Toggle all / invert selection |
| Back | Choose this menu item to leave a picker or submenu |
| Ctrl+C | Cancel a prompt. While hosting the site, stop the server. |

Use `./winmore_cli tui` to open the main menu with options, for example `./winmore_cli tui --offline`. Without a terminal, the bare command prints help. For automation, supply a direct command and its arguments.

## Local site

Choose **Open site** or run `./winmore_cli site`. The launcher generates missing site content, prepares the replay card index, builds the frontend and opens the local practice server in your browser. For site playback, the server prefers a compatible `/Volumes/OSCOO-MD200/Applications/MDPro3 Full Deck Studio` package and falls back to `/Volumes/OSCOO-MD200/Applications/MDPro3 DuelingBook 3D`. Set `MDPRO3_REPLAY_PLAYER` to explicitly select a compatible player. The CLI replay launcher retains its own default. The home page's **Replays and lessons** tile searches prepared lessons and replays across guides. Select a Medius route or a specific replay game, then choose **Open in MDPro3**; opening the page alone does not start playback. Guided lines are presentation drafts, not engine-certified rulings. A missing replay game displays a conversion command: save its DuelingBook response as JSON, run the command with `--art`, and refresh the catalogue. Static hosting cannot launch the local player.

- Keep the terminal open. If the browser does not appear, copy the printed URL.
- The usual address is `http://127.0.0.1:8765/`. If another process owns that port, use the alternate address printed by the launcher.
- Select **Lesson library**, **Lesson designer** or **Toon replays** in the sidebar. You can also append `#lesson-library`, `#lesson-designer` or `#duelingbook` to the printed base URL.
- Press Ctrl+C in the hosting terminal to stop the server. When started from the menu, this returns you to the menu. Closing the browser tab alone leaves the server running.

For changes to existing generated guide data, run `uv run python -m yugioh_tools build` from the repository root before reopening the site. The launcher generates content automatically when `web/public/generated/content.json` is missing.

## Lessons

### Find a stored lesson

Choose **Open ygolesson → Search stored lessons**. Search by title, identifier, folder or objective. Try `practice lucina`. The picker reads the Herald example, `data/practice/` and the lesson output directory. Select a result and press Enter.

**Notes** means an authored draft still has unresolved steps. The launcher displays its objective and steps in the terminal. Other files go to MDPro3, where the installed player determines whether it can run them. The [practice guide](interruption-lessons.md) explains native validation. DuelingBook recordings can contain text-only events and still play.

### Open a file from another folder

Choose **Open ygolesson → Enter a .ygolesson path**. For example, type `data/prac`, press Tab to complete `data/practice/`, type `lucina-a`, then press Enter on `lucina-ash.ygolesson`.

The picker accepts relative paths, absolute paths and `~/`. Type spaces directly without shell quotes. It suggests directories and files ending in `.ygolesson`. Files must be at most 1 MiB and pass lesson validation. Renaming an unrelated JSON file will not convert it.

In a shell, quote paths containing spaces. Close the player to return to the launcher.

```sh
./winmore_cli lesson data/practice/lucina-ash.ygolesson
./winmore_cli lesson "$HOME/Downloads/My Lesson.ygolesson"
```

## DuelingBook

### Choose a replay

Select **Open DB replay → Search stored replays**. Try `unchained 86919643`. Search covers the [Toon list](../db_replays/toon_vs_meta.md), cached JSON, the SQLite index and exported replay lessons. Player and card searches depend on available metadata.

| Result label | What happens when you open it |
| --- | --- |
| Lesson | Opens an existing export directly |
| Cached | Converts the local response and offers playback |
| SQL lesson | Restores the selected game from SQLite and offers playback |
| Indexed · online | The index contains metadata. Capture is still needed to reconstruct the field. |
| Online | Opens the DuelingBook verification window |

Alternatively, choose **Paste a DuelingBook link** and paste one complete HTTPS URL. In the shell, quote the URL so `&` stays in the argument.

```sh
URL='https://www.duelingbook.com/replay?id=1106521-87129184&match=2'
./winmore_cli db "$URL"
```

The `id` identifies the recording. `match=2` selects the second match. Adding `&game=2` starts with its second game. Both selectors default to 1. Conversion writes one file per game from the selected game onward in that match. Playback opens the first. To play another exported game, open its file from **Open ygolesson**.

**Choose `db` for playback and `convert` for regeneration.** The `db` shortcut reuses an existing matching lesson. To rebuild after correcting a response, run `./winmore_cli convert --json ./view-replay.json "$URL"`. The explicit JSON takes precedence over cache lookup.

### Capture and verification

Playback prefers Full Deck Studio and falls back to DuelingBook 3D. Use `MDPRO3_REPLAY_PLAYER` or `--player` to override the package.

1. Paste the replay URL into **Open DB replay**, or run `./winmore_cli db "$URL"`.
2. Complete any CAPTCHA in the Win More replay window. The window closes automatically when DuelingBook returns the matching replay. Closing it yourself cancels capture. No clipboard or Developer Tools step is required.
3. Wait for **Saved to SQL**. Choose **Yes** at **Open in MDPro3 now?** to play the first game or **No** to keep the lessons for later. Explicit `--play` and unattended exports skip the question.

**Inside MDPro3 Studio**, open a DuelingBook URL from File and complete the same verification. Studio loads the first selected game in the current client. A game already stored in SQL can load offline.

Each converted game is stored as a full `.ygolesson` JSON document under **replay_lessons → payload**, keyed by recording, match and game. The launcher can recreate exported files from these rows even if the raw recording is missing. Keep the local cache private because raw recordings can include chat and hidden cards.

For an already saved response, use **Convert or export replays → Import a saved view-replay JSON and URL** or run the following command.

```sh
./winmore_cli convert --json ./view-replay.json "$URL" --out ./my-lessons
```

This reads the provided JSON directly. For future cache lookup, place a copy in the cache named after the exact recording ID, such as `1106521-87129184.json`. The `cached` label checks file presence. Conversion validates its contents.

### Replay controls and limits

| Control | Action |
| --- | --- |
| Click the indicated card | Follow a prompted hand or field action |
| Next / Right Arrow | Advance a step, including an opponent move |
| Space | Start or pause automatic playback |
| R | Restart the replay |

Playback follows the recorded line. It cannot adjudicate a different choice. The export summary reports **text only** for events that do not update the field and **inferred card slots** for reconstructed positions. Unknown identities, unsupported mechanics or missing artwork can make the board incomplete. See [replay fidelity and limits](../db_replays/README.md#fidelity-and-limits).

## Batch export

The terminal progress bar shows the recording number and conversion stage. Reading, conversion, writing, indexing and optional artwork advance the bar as each stage starts. The percentage measures stages, not elapsed time. Redirected logs keep the per-game summaries without terminal animation.

The CLI saves each requested DuelingBook URL to `replay_bookmarks` before opening the browser or reusing a lesson. The bookmark survives a cancelled verification, missing recording or failed conversion. Find it in **Open DB replay → Search stored replays** or **Open site → Toon replays → Replay catalogue**. A link marked **Awaiting capture** still needs a successful replay response for playback. Retry the same URL to continue. The catalogue refreshes on window focus and every 30 seconds.

Each successful URL conversion adds the normalized URL, including its starting match and game, to `replay_urls` in the selected cache's `index.sqlite3`. The recording's filtered moves and card summary are shared across selections. Repeating a URL updates the timestamp and preserves open counts. This also works with `--json` and offline cache hits. The built-in demo skips the live index. If indexing fails, the CLI reports the error before launching playback. Run `convert` again to retry.

Choose **Open DB replay → Convert or export replays** or run `./winmore_cli export`.

1. Choose a URL, the Toon library, cached recordings, a Markdown or HTML file, a saved response plus URL, or the simulation.
2. For several choices, press Space to select each one and Enter to submit. The cache picker uses known library selectors and otherwise defaults to match 1. Paste a specific URL for another match.
3. Choose **Lessons only**, **Lessons and artwork** or **Export and play the first game**. When playing, confirm the directory containing `MDPro3.app`.
4. Accept the output directory or type another path. Confirm browser capture if prompted. Review the summary before starting another batch.

```sh
# List the supplied links and cache status without starting capture.
./winmore_cli list
./winmore_cli list db_replays/sample_duelingbook_source_1.html

# Convert a list. Each uncached recording needs a browser response.
./winmore_cli convert db_replays/toon_vs_meta.md --out ./my-lessons

# Use local responses only. Missing recordings are reported.
./winmore_cli convert --offline --cache ./recordings --out ./my-lessons "$URL"

# Export the simulation with available local artwork.
./winmore_cli --demo --art --out ./my-lessons
```

A batch accepts several URLs and files in one command. Duplicate selections write each game once. Repeating a conversion replaces matching output files. Copy hand-edited lessons elsewhere first. A capture failure stops further captures in the batch, but the converter still tries cached responses. Successful exports remain available. Automatic playback waits for a successful batch.

## Card database updates

**Shut down the replay player before updating.** Choose **Developer / Debug → Update card database**, then **Native MDPro3** or **YGO Omega**. **Back** returns without changing anything. From the command line:

```sh
./winmore_cli debug cards mdpro3
OMEGA_CARD_DB='/path/to/readable/cards.cdb' ./winmore_cli debug cards omega --player '/path/to/MDPro3 package'
```

Both sources update the selected MDPro3 replay player. Omit `--player` to use the usual replay player (`MDPRO3_REPLAY_PLAYER` or the launcher default). For Omega, set `OMEGA_CARD_DB` to override the source with a readable card database file; it does not change the destination. The updater replaces the destination database atomically rather than writing a partial database in place. Restart the player after the update finishes.

Native mode downloads the English catalog from the MDPro3 repository. If the download fails, it reports the failure and uses the local `extern/MDPro3` checkout (override with `MDPRO3_CHECKOUT`). The checkout is not refreshed and may be older. Omega mode requires readable SQLite: if the installed `Bundles/db` is not SQLite, supply an English Omega SQLite export with `OMEGA_CARD_DB`. An incompatible source leaves the player catalog unchanged. Neither option updates scripts or artwork.

## Banlist updates

When Konami publishes a new list, choose **Developer / Debug → Update banlist**. Paste the dated English TCG link from [Konami's list page](https://www.yugioh-card.com/en/limited/). Press Enter on an empty prompt to go back. This operation uses uv and HTTPS and works without Docker.

```sh
./winmore_cli debug banlist 'https://www.yugioh-card.com/en/limited/list_2026-10-19/'
```

Check the effective date and counts printed after import. For the example above, expect 256 cards, including 156 Forbidden, 93 Limited and 7 Semi-Limited. The delayed restriction on Perfectron Hydradrive Dragon starts November 11, 2026.

- **Updated** means the data changed. The importer validates the date, table columns, names, restrictions and supported delayed changes before publishing the snapshot.
- **Already current** means the existing snapshot matches. Its Markdown and editorial notes stay intact. The SQLite index is refreshed.
- A future list becomes applicable on its effective date. Historical snapshots remain available. Same-date corrections save the previous Markdown under `data/cache/banlists/` with a content hash in the filename.

The app reads `data/TCG_banlists/YYYY-MM-DD.md` for legality checks. The local index at `data/cache/banlists/index.sqlite3` contains `banlists` and `restrictions`. In `restrictions`, `list_date` identifies the release and `effective` records the card-specific date. The live pgAdmin viewer includes these records when the index exists at startup.

## Database inspector

Start Docker Desktop or Docker Engine with Compose. Choose **Developer / Debug** or run `./winmore_cli debug`.

| Menu item | Direct command | Default page |
| --- | --- | --- |
| Open pgAdmin · live database | `./winmore_cli debug db` | [Live pgAdmin](http://127.0.0.1:8766/) |
| Open pgAdmin · sample database | `./winmore_cli debug sample` | [Sample pgAdmin](http://127.0.0.1:8767/) |

The first launch downloads the containers and builds the SQLite adapter. The launcher opens pgAdmin in local desktop mode. No login is required. Anyone with access to the local port can view these records. Keep the port on loopback.

1. In **Object Explorer**, expand **Servers → Win More (read only) → Databases → replays → Schemas → public → Views**.
2. Right-click **moves** for all moves or **opponent_moves** for opponent actions. Choose **View/Edit Data → All Rows**. Despite the menu label, the viewer has SELECT permission only. The sample contains 20 moves, including opponent steps 4, 5, 7, 19 and 20.
3. For a specific recording, open **Query Tool** on the **replays** database and run the following example against the sample.

```sql
SELECT step, actor, action, card
FROM public.opponent_moves
WHERE replay = '1-42'
ORDER BY step;
```

SQLite saves links locally even when Docker is unavailable. The CLI starts the read-only PostgreSQL adapter in the background when needed. Opening pgAdmin remains a separate menu action. Check `viewer.log` in the selected cache if startup fails, or set `WINMORE_AUTO_VIEWER=0` to disable background startup. Use **public → Views → replay_bookmarks** for requested links, including pending captures.

The live viewer requires an existing `data/cache/duelingbook/index.sqlite3`. Open a replay link to create it, then open **public → Views → replay_urls** to see converted links. Use `./winmore_cli debug db --cache DIR` to select another folder containing that file. The viewer does not create or update the live index. The sample initializes a separate fixture on first use.

Docker mounts the SQLite files read-only into a private PostgreSQL adapter. Its foreign tables read the original files directly. pgAdmin connects as the restricted `viewer` role, and PostgreSQL has no published host port. Refresh a view to see new rows. On Docker Desktop, allow a few seconds for a completed write to reach the mount. If you replace an entire SQLite file or add tables, stop and relaunch the viewer to reconnect. When the CLI banlist index exists, the live viewer includes **tcg_banlists** and **tcg_restrictions**. Viewer settings and query history are temporary.

**Leaving the menu keeps the viewers running.** Use the stop command printed by the launcher, especially if you changed the port. For the default ports, run the corresponding command from the repository root.

```sh
docker compose -p ygo-replay-live -f compose.replays.yaml down
docker compose -p ygo-replay-demo -f compose.replays.yaml down
```

## Command reference

| Command | Purpose |
| --- | --- |
| `./winmore_cli` or `./winmore_cli tui` | Main menu |
| `./winmore_cli site` | Build, serve and open the local site |
| `./winmore_cli lesson FILE.ygolesson` | Open one validated file or read its notes |
| `./winmore_cli db URL` | Reuse an export or convert and play a replay |
| `./winmore_cli list [SOURCE ...]` | Print cache status, matchup and URL. Defaults to the Toon list. |
| `./winmore_cli [convert] SOURCE ...` | Export one or more URLs, Markdown lists or saved HTML files. The word `convert` is optional. |
| `./winmore_cli export` | Interactive batch converter |
| `./winmore_cli --demo` | Export the simulation without a source argument |
| `./winmore_cli debug` | Developer / Debug submenu |
| `./winmore_cli debug cards {mdpro3,omega}` | Update the selected replay player’s card database |
| `./winmore_cli debug banlist URL` | Update TCG snapshots and SQLite |
| `./winmore_cli debug db` / `./winmore_cli debug sample` | Inspect live or sample replay moves |
| `./winmore_cli -h` or `./winmore_cli --help` | Show usage |

In this table, replace uppercase arguments with your values. Brackets mark optional arguments. Do not type the brackets or ellipses.

| Option | Use |
| --- | --- |
| `--offline` | Prevent replay capture. This does not disable dependency installation, site hosting or the banlist updater. |
| `--json FILE` | Supply one saved response and one replay URL. Omit `--demo`. |
| `--cache DIR` | Set the raw replay cache, also used for the live replay index. |
| `--out DIR` | Set the lesson destination or directory searched for existing exports. Defaults to `CACHE/lessons`. |
| `--database FILE` | Use an English MDPro3 `cards.cdb` for conversion. This is the card catalog, distinct from the replay and banlist indexes. |
| `--art` | Export available images into `Art/` below the lesson destination. |
| `--play` | Include artwork and launch the first converted game after success. |
| `--player DIR` | Choose the package containing `MDPro3.app`. Implies playback for conversion. |

For scripts, check the direct command's exit status. Zero indicates success. Invalid input, a failed download or a partial batch can return a nonzero status. A successful write alone does not guarantee the player launched. Inspect the printed summary and log.

## Configuration

The launcher resolves user-supplied relative paths from the directory where you invoked it. Use absolute paths for environment variables. Pass the **package directory** containing `MDPro3.app`, `Data/` and `Art/` when selecting a player.

```sh
# Defaults on the development Mac. Replace with your package locations.
export YGOTOOLS_MDPRO3_ROOT="/Volumes/OSCOO-MD200/Applications/MDPro3 Lesson Studio"
export MDPRO3_REPLAY_PLAYER="/Volumes/OSCOO-MD200/Applications/MDPro3 Full Deck Studio"
export MDPRO_CARD_DB="$MDPRO3_REPLAY_PLAYER/Data/locales/en-US/cards.cdb"
```

| Variable | Purpose |
| --- | --- |
| `YGOTOOLS_MDPRO3_ROOT` | Practice player and local site integration |
| `MDPRO3_REPLAY_PLAYER` | DuelingBook replay player, including replay-mode lesson files |
| `MDPRO_CARD_DB` | Card database for standalone exports when no player or explicit database is selected |
| `LESSON_REPLAY_CACHE` | Replay cache directory. `--cache` takes precedence. |
| `REPLAY_DEBUG_PORT` | Override the selected inspector's port, for example `REPLAY_DEBUG_PORT=8770 ./winmore_cli debug db`. |

For a single conversion, `--database` overrides the package database. With no explicit database or player, the converter can use the configured Omega database, the replay card index and resolved names in `data/cards.json`. See [Omega asset setup](omega-assets.md) for local paths.

### Files and privacy

| Default path | Contents |
| --- | --- |
| `data/cache/duelingbook/<id>.json` | Raw response shared across games |
| `data/cache/duelingbook/index.sqlite3` | Playable lessons, replay metadata and move history |
| `data/cache/duelingbook/lessons/db-<id>-m<match>-g<game>.ygolesson` | Exported game |
| `data/cache/duelingbook/lessons/Art/` | Images exported alongside lessons |
| `lesson-player.log` | Native log in the lesson data directory, usually the player package or export folder |
| `.cache/replay-debug/index.sqlite3` | Isolated inspector sample when started from this checkout |

Keep raw recordings, indexes, player logs and lessons private. Exported lessons can contain the pilot's starting hand and the source URL. When moving an export, keep its sibling `Art/` folder with it.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No menu appears | Run `./winmore_cli tui` in an interactive terminal. Check Node 24 and npm are on your PATH. |
| No lesson suggestions | Check the directory, filename prefix and extension. Tab into a folder before typing the next part. |
| Only notes appear | The draft contains unresolved steps. Try `data/practice/lucina-ash.ygolesson` with a compatible player. |
| Missing player or card database | Check the package directory and `Data/locales/en-US/cards.cdb`. Use `--player` or `--database` to override defaults. |
| Missing recording or verification timeout | Check the exact ID, remove `--offline` to permit capture or use [manual response import](#capture-and-verification). |
| Cached JSON fails to parse | Preserve the original elsewhere. Replace it with a successful response for that ID. A saved HTML page cannot substitute for the response. |
| An old replay keeps opening | Use `convert` to regenerate the lesson. Supply `--json` if the cached recording itself is stale. |
| Site page cannot be reached | Use the URL printed by the running process. Port 8765 may already be occupied. |
| Live inspector is empty | Choose a populated application index with `--cache DIR` or open the sample. The viewer reads indexed records only. |
| Another inspector configuration is running | Choose a different `REPLAY_DEBUG_PORT` or stop the previous project using its printed command. |
| Banlist update fails | Use the dated English HTTPS page. An unexpected date, table layout or unsupported exception needs review before importing. |
