import { DatabaseSync } from "node:sqlite";
import { parseLesson } from "../src/lessons/document.ts";
import { once } from "node:events";
import { parseArgs } from "node:util";
import {
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { replayCatalog, exportArtwork, output } from "./replay-catalog.mjs";
import { replayLessons, replayLinks } from "../src/duelingbook/lesson.ts";
import { capture } from "./capture-duels.mjs";

import {
  readLesson,
  pathChoices,
  storedLessons,
  storedReplays,
  filterChoices,
} from "./launcher-library.mjs";

const usage = `YGO Win More

  ./winmore_cli                         Open the main menu
  ./winmore_cli site                    Serve and open the local frontend
  ./winmore_cli lesson FILE.ygolesson   Open a lesson in the player or read draft notes
  ./winmore_cli db URL                  Import a DuelingBook link and offer playback
  ./winmore_cli debug                   Open Developer / Debug
  ./winmore_cli debug banlist URL       Update the official TCG banlist
  ./winmore_cli debug cards {mdpro3,omega}  Update the replay player card database
  ./winmore_cli debug db                Open the read-only app database in pgAdmin
  ./winmore_cli debug sample            Inspect simulated moves in pgAdmin
  ./winmore_cli export                  Open the batch conversion menu

  ./winmore_cli tui                     Open the interactive menu (default on a terminal)
  ./winmore_cli list [SOURCE ...]       Show library or source links and cache status
  ./winmore_cli [convert] SOURCE ...    Convert replay URLs, Markdown lists or saved HTML
  ./winmore_cli --demo                  Convert the simulated duel offline

Quote URLs containing &. A link selects one match from its requested game onward.

  --json FILE      Use a saved view-replay response with one URL
  --offline        Only read local recordings
  --cache DIR      Recording cache (default data/cache/duelingbook)
  --out DIR        Lesson destination (default CACHE/lessons)
  --database FILE  English cards.cdb
  --art            Export local card artwork with uv
  --play           Export artwork and launch the first game in MDPro3
  --player DIR     Like --play with a specific MDPro3 package directory
  -h, --help       Show this help`;

const cwd = process.env.REPLAY_CWD ?? process.cwd();
const library = resolve("../db_replays/toon_vs_meta.md");
const fullStudio = "/Volumes/OSCOO-MD200/Applications/MDPro3 Full Deck Studio";
const installedStudio = existsSync(
  resolve(fullStudio, "MDPro3.app/Contents/MacOS/MDPro3"),
);
const defaultPlayer =
  process.env.MDPRO3_REPLAY_PLAYER ||
  (installedStudio
    ? fullStudio
    : "/Volumes/OSCOO-MD200/Applications/MDPro3 DuelingBook 3D");
function sources(args) {
  const links = new Map();
  for (const arg of args) {
    const found = replayLinks(
      /^https?:\/\//i.test(arg) ? arg : readFileSync(resolve(cwd, arg), "utf8"),
    );
    if (!found.length)
      throw Error("No valid DuelingBook replay found in " + arg);
    for (const link of found) links.set(link.url, link);
  }
  return [...links.values()];
}
const demo = [
  {
    id: "demo",
    match: 1,
    game: 1,
    url: "Simulated Toon opening (db_replays/simulated.json)",
  },
];

const lessonPlayer = resolve(
  cwd,
  process.env.YGOTOOLS_MDPRO3_ROOT ||
    (installedStudio
      ? fullStudio
      : "/Volumes/OSCOO-MD200/Applications/MDPro3 Lesson Studio"),
);
function launch(app, file, data) {
  console.log("Launching", file);
  const result = spawnSync(
    app,
    [
      "--lesson",
      file,
      "--lesson-data",
      data,
      "-screen-fullscreen",
      "0",
      "-screen-width",
      "1280",
      "-screen-height",
      "800",
      "-logFile",
      resolve(data, "lesson-player.log"),
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0)
    throw Error(
      "Could not run replay player. Check the package path and lesson-player.log.",
    );
}
function openLesson(file, player) {
  const { doc, draft, replay } = readLesson(file);
  player ??= replay ? resolve(cwd, defaultPlayer) : lessonPlayer;
  console.log(doc.title, "\n" + doc.objective);
  if (draft) {
    console.log("Study notes · this draft has unresolved steps.");
    for (const [i, node] of doc.graph.nodes.entries())
      console.log(i + 1, node.note || node.unresolved || node.action);
    return;
  }
  const app = resolve(player, "MDPro3.app/Contents/MacOS/MDPro3");
  if (!existsSync(app))
    throw Error(
      "Set YGOTOOLS_MDPRO3_ROOT or --player to your MDPro3 Full Deck Studio directory.",
    );
  const data = existsSync(resolve(dirname(file), "Art"))
    ? dirname(file)
    : player;
  launch(app, file, data);
}
const cardSources = [
  { name: "Native MDPro3", value: "mdpro3" },
  { name: "YGO Omega", value: "omega" },
];
function developerAction(mode, cache, argument, player) {
  const args =
    mode === "banlist"
      ? ["-m", "yugioh_tools.update_banlist", argument]
      : mode === "cards"
        ? [
            "-m",
            "yugioh_tools.update_cards",
            argument,
            player ?? resolve(cwd, defaultPlayer),
          ]
        : ["db_replays/debug/inspect_replays.py", mode];
  const result = spawnSync("uv", ["run", "python", ...args], {
    cwd: "..",
    stdio: "inherit",
    env: { ...process.env, LESSON_REPLAY_CACHE: cache },
  });
  if (result.error) throw result.error;
  return result.status === 0;
}
async function site(player, cache) {
  const env = {
    ...process.env,
    LESSON_REPLAY_CACHE: cache,
    YGOTOOLS_MDPRO3_ROOT: player,
  };
  if (!existsSync("public/generated/content.json")) {
    const build = spawnSync(
      "uv",
      ["run", "python", "-m", "yugioh_tools", "build"],
      { cwd: "..", stdio: "inherit", env },
    );
    if (build.status !== 0)
      throw build.error ?? Error("Site content build failed.");
  }
  console.log("Preparing the local site…");
  const art = spawnSync(process.execPath, ["scripts/site-card-art.mjs"], {
    stdio: "inherit",
    env,
  });
  if (art.status !== 0)
    console.warn("Could not prepare the local artwork index.");
  const frames = spawnSync(process.execPath, ["scripts/replay-frames.mjs"], {
    stdio: "inherit",
    env,
  });
  if (frames.status !== 0)
    throw frames.error ?? Error("Replay index build failed.");
  const { build } = await import("vite");
  await build({ logLevel: "error" });
  const server = spawn(
    "uv",
    ["run", "python", "-m", "yugioh_tools.duel", "--open"],
    { cwd: "..", stdio: "inherit", env },
  );
  const stop = () => server.kill("SIGINT");
  process.once("SIGINT", stop);
  try {
    const [code, signal] = await once(server, "exit");
    if (code !== 0 && code !== 130 && signal !== "SIGINT")
      throw Error("Local site server stopped unexpectedly.");
  } finally {
    process.off("SIGINT", stop);
  }
}
function saveReplayLinks(links, cache) {
  const recordings = links.filter((link) => link.id !== "demo");
  if (!recordings.length) return;
  const result = spawnSync(
    "uv",
    [
      "run",
      "python",
      "-m",
      "yugioh_tools.duel.replay_glossary",
      cache,
      "--bookmark",
    ],
    {
      cwd: "..",
      input: JSON.stringify(
        recordings.map(({ id, url, match, game }) => ({
          id,
          url,
          match,
          game,
        })),
      ),
      encoding: "utf8",
    },
  );
  if (result.error || result.status !== 0)
    throw (
      result.error ??
      Error(result.stderr.trim() || "Could not save replay URLs.")
    );
  if (process.env.WINMORE_AUTO_VIEWER === "0") return;
  const log = openSync(resolve(cache, "viewer.log"), "a", 0o600);
  try {
    const worker = spawn(
      "uv",
      ["run", "python", "db_replays/debug/inspect_replays.py", "ensure"],
      {
        cwd: "..",
        detached: true,
        stdio: ["ignore", log, log],
        env: { ...process.env, LESSON_REPLAY_CACHE: cache },
      },
    );
    worker.on("error", (error) =>
      console.warn("Database viewer:", error.message),
    );
    worker.unref();
  } finally {
    closeSync(log);
  }
}
async function openReplay(link, values) {
  const file =
    link.file ??
    resolve(values.out, `db-${link.id}-m${link.match}-g${link.game}.ygolesson`);
  const player = values.player ?? resolve(cwd, defaultPlayer);
  if (!values.json && existsSync(file)) {
    saveReplayLinks([link], values.cache);
    openLesson(file, player);
    return true;
  }
  return convert([link], { ...values, player, askPlayback: !values.play });
}
async function convert(links, values) {
  const { cache, out: dest } = values;
  if (!values.demo) saveReplayLinks(links, cache);
  const terminal = process.stderr.isTTY;
  const progress = (fraction, label, finish = false) => {
    if (!terminal) return;
    const width = process.stderr.columns || 80;
    const filled = Math.floor(fraction * 16);
    const bar = "█".repeat(filled) + "░".repeat(16 - filled);
    const line = `[${bar}] ${String(Math.floor(100 * fraction)).padStart(3)}% ${label}`;
    process.stderr.write(
      "\r\x1b[2K" +
        line.slice(0, Math.max(1, width - 1)) +
        (finish ? "\n" : ""),
    );
  };
  let failed = false;
  const app =
    values.player && resolve(values.player, "MDPro3.app/Contents/MacOS/MDPro3");
  if (app && !existsSync(app))
    throw Error(
      "Missing replay player at " +
        app +
        ". Set MDPRO3_REPLAY_PLAYER or use --player DIR.",
    );
  mkdirSync(dest, { recursive: true });
  const stored = new Map();
  if (!values.json && !values.demo) {
    const db = new DatabaseSync(resolve(cache, "index.sqlite3"), {
      readOnly: true,
    });
    try {
      const query = db.prepare(
        "SELECT game, payload FROM replay_lessons WHERE replay_id=? AND match_no=? AND game>=? ORDER BY game",
      );
      for (const link of links) {
        if (
          !values.askPlayback &&
          !process.env.WINMORE_NATIVE_IMPORT &&
          existsSync(resolve(cache, link.id + ".json"))
        )
          continue;
        const rows = query.all(link.id, link.match, link.game);
        if (rows[0]?.game !== link.game) continue;
        stored.set(
          link.url,
          rows.map((row) => {
            const doc = parseLesson(Buffer.from(row.payload));
            if (
              doc.id !== `db-${link.id}-m${link.match}-g${row.game}` ||
              doc.setup.rules !== "duelingbook-replay-v1"
            )
              throw Error("Stored lesson identity mismatch.");
            return doc;
          }),
        );
      }
    } finally {
      db.close();
    }
  }
  if (!values.offline && !values.json && !values.demo) {
    mkdirSync(cache, { recursive: true });
    try {
      await capture(
        links.filter((link) => !stored.has(link.url)),
        cache,
        terminal
          ? (index, count, id) =>
              progress(
                index / count,
                `Capture ${index + 1}/${count} · verify ${id} in browser`,
                true,
              )
          : undefined,
      );
    } catch (error) {
      if (error.name === "ExitPromptError") throw error;
      console.error(error.message);
      if (
        !stored.size &&
        !links.some(({ id }) => existsSync(resolve(cache, id + ".json")))
      )
        return false;
      console.error("Capture stopped. Converting available cached responses.");
      failed = true;
    }
  }
  progress(0, "Loading card catalog", true);
  const rows = replayCatalog(
    values.database ??
      (values.player
        ? resolve(values.player, "Data/locales/en-US/cards.cdb")
        : undefined),
  );
  if (!rows.length && (values.database || values.player))
    throw Error(
      "Cannot read the selected database. Use --database with an English cards.cdb, or --player with a staged MDPro3 package.",
    );
  // The desktop card database may predate cards in the current format.
  const catalog = existsSync(output)
    ? JSON.parse(readFileSync(output, "utf8"))
    : {};
  for (const card of JSON.parse(readFileSync("../data/cards.json", "utf8"))) {
    if (card.resolution === "resolved")
      catalog[card.name] = { id: card.id, type: catalog[card.name]?.type ?? 0 };
  }
  for (const row of rows) catalog[row.name] = row;
  const ids = new Set();
  const written = new Set();
  const artwork = values.art || values.player;
  const total = links.length * 4 + (artwork ? 1 : 0);
  for (const [index, link] of links.entries()) {
    const stage = (step, action) =>
      progress(
        (index * 4 + step) / total,
        `${index + 1}/${links.length} · ${action} · ${link.id}`,
      );
    const reports = [];
    const file = values.demo
      ? "../db_replays/simulated.json"
      : (values.json ?? cache + "/" + link.id + ".json");
    try {
      stage(0, "Reading");
      const saved = stored.get(link.url);
      if (!saved && !existsSync(file))
        throw Error(
          "Missing recording " + file + ". Supply --json or capture online.",
        );
      const data = saved ? null : JSON.parse(readFileSync(file, "utf8"));
      stage(1, "Converting");
      if (data?.id != null && String(data.id) !== link.id.split("-").at(-1))
        throw Error("Duel ID differs from link.");
      const docs = saved ?? replayLessons(data, link, catalog);
      if (!saved)
        for (const doc of docs) parseLesson(Buffer.from(JSON.stringify(doc)));
      if (saved) reports.push("Loaded from SQL · " + link.url);
      else if (!values.demo) {
        stage(2, "Saving lessons to SQL");
        const result = spawnSync(
          "uv",
          [
            "run",
            "python",
            "-m",
            "yugioh_tools.duel.replay_glossary",
            cache,
            link.id,
            String(link.match),
            String(link.game),
          ],
          {
            cwd: "..",
            input: JSON.stringify({ recording: data, lessons: docs }),
            encoding: "utf8",
          },
        );
        if (result.error) throw result.error;
        if (result.status !== 0)
          throw Error(result.stderr.trim() || "Replay indexing failed.");
        reports.push(`Saved to SQL · ${docs.length} lesson(s) · ${link.url}`);
      }
      stage(3, "Writing lessons");
      for (const doc of docs) {
        const target = dest + "/" + doc.id + ".ygolesson";
        if (written.has(target)) continue;
        writeFileSync(target, JSON.stringify(doc), { mode: 0o600 });
        written.add(target);
        for (const c of doc.setup.player.main) ids.add(c.passcode);
        for (const node of doc.graph.nodes)
          if (node.presentation.code) ids.add(node.presentation.code);
        const inferred = doc.graph.nodes.filter(
          (n) => n.presentation.inferred,
        ).length;
        const annotations = doc.graph.nodes.filter(
          (n) => n.presentation.annotation,
        ).length;
        reports.push(
          `${target} ${doc.graph.nodes.length} steps, ${annotations} text only ${inferred} inferred card slots`,
        );
      }
    } catch (e) {
      if (terminal) process.stderr.write("\r\x1b[2K");
      console.error(link.url, e.message);
      failed = true;
    } finally {
      if (terminal) process.stderr.write("\r\x1b[2K");
      for (const report of reports) console.log(report);
    }
  }
  console.log(`Wrote ${written.size} lesson(s) to ${dest}`);
  let play = Boolean(app);
  if (
    !failed &&
    written.size &&
    !process.env.WINMORE_NATIVE_IMPORT &&
    process.stdin.isTTY &&
    process.stdout.isTTY &&
    (values.askPlayback ||
      (!app && !values.demo && links.length === 1 && !values.exportOnly))
  ) {
    const { confirm } = await import("@inquirer/prompts");
    play = await confirm({ message: "Open in MDPro3 now?", default: true });
  }
  if ((values.art || play) && ids.size) {
    progress((links.length * 4) / total, "Exporting artwork", true);
    if (!exportArtwork(ids, resolve(dest, "Art")))
      throw Error("Artwork extraction failed.");
  }
  progress(1, failed ? "Finished with errors" : "Conversion complete", true);
  if (play && written.size && !failed) {
    const [first] = written;
    if (app) launch(app, first, dest);
    else openLesson(first);
  }
  return !failed;
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      database: { type: "string" },
      player: { type: "string" },
      play: { type: "boolean" },
      offline: { type: "boolean" },
      json: { type: "string" },
      out: { type: "string" },
      cache: { type: "string" },
      art: { type: "boolean" },
      demo: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const terminal = process.stdin.isTTY && process.stdout.isTTY;
  const command = [
    "site",
    "debug",
    "lesson",
    "db",
    "export",
    "list",
    "convert",
    "tui",
    "help",
  ].includes(positionals[0])
    ? positionals.shift()
    : !process.argv.slice(2).length
      ? terminal
        ? "tui"
        : "help"
      : "convert";
  for (const key of ["cache", "out", "player", "database", "json"]) {
    if (values[key] !== undefined) {
      if (!values[key].trim()) throw Error("Empty path for --" + key);
      values[key] = resolve(cwd, values[key]);
    }
  }
  values.cache ??= process.env.LESSON_REPLAY_CACHE
    ? resolve(cwd, process.env.LESSON_REPLAY_CACHE)
    : resolve("../data/cache/duelingbook");
  values.out ??= resolve(values.cache, "lessons");
  if (values.play) values.player ??= resolve(cwd, defaultPlayer);
  const status = (link) =>
    existsSync(resolve(values.cache, link.id + ".json")) ? "cached" : "missing";
  if (values.help || command === "help") console.log(usage);
  else if (command === "debug" && positionals.length) {
    const [mode, argument] = positionals;
    if (
      mode === "cards" &&
      (positionals.length !== 2 ||
        !cardSources.some(({ value }) => value === argument))
    )
      throw Error(
        "Use ./winmore_cli debug cards {mdpro3,omega} [--player DIR].",
      );
    if (
      mode === "banlist" || mode === "cards"
        ? positionals.length !== 2
        : positionals.length !== 1 || !["db", "sample"].includes(mode)
    )
      throw Error(
        "Use ./winmore_cli debug, ./winmore_cli debug db, ./winmore_cli debug banlist URL or ./winmore_cli debug sample.",
      );
    if (!developerAction(mode, values.cache, argument, values.player))
      process.exitCode = 1;
  } else if (command === "site")
    await site(values.player ?? lessonPlayer, values.cache);
  else if (command === "lesson") {
    if (positionals.length !== 1) throw Error("Supply one .ygolesson file.");
    openLesson(resolve(cwd, positionals[0]), values.player);
  } else if (command === "db") {
    if (
      positionals.length !== 1 ||
      !/^https:\/\//i.test(positionals[0]) ||
      replayLinks(positionals[0]).length !== 1
    )
      throw Error("Supply one DuelingBook replay URL.");
    if (!(await openReplay(sources(positionals)[0], values)))
      process.exitCode = 1;
  } else if (command === "list") {
    for (const link of sources(positionals.length ? positionals : [library]))
      console.log([status(link), link.opponent, link.url].join("\t"));
  } else if (command === "convert") {
    if (values.demo && (positionals.length || values.json))
      throw Error("Use --demo without other sources.");
    const links = values.demo ? demo : sources(positionals);
    if (!links.length || (values.json && links.length !== 1))
      throw Error(
        "Supply a replay URL or file. --json requires one link. See ./winmore_cli --help.",
      );
    if (!(await convert(links, values))) process.exitCode = 1;
  } else {
    if (!terminal)
      throw Error(
        "The menu requires an interactive terminal. See ./winmore_cli --help.",
      );
    if (positionals.length || values.demo || values.json)
      throw Error("Choose the source inside the menu or use convert.");

    const { input, select, checkbox, confirm, search } =
      await import("@inquirer/prompts");
    const askLink = () =>
      input({
        message: "DuelingBook URL",
        validate: (v) =>
          (/^https:\/\//i.test(v) && replayLinks(v).length === 1) ||
          "Paste one HTTPS replay link",
      });
    const back = { name: "Back", value: "back" };
    async function debugMenu() {
      while (true) {
        const mode = await select({
          message: "Developer / Debug",
          choices: [
            { name: "Open pgAdmin · live database", value: "db" },
            { name: "Update banlist", value: "banlist" },
            { name: "Update card database", value: "cards" },
            { name: "Open pgAdmin · sample database", value: "sample" },
            back,
          ],
        });
        if (mode === "back") return;
        if (mode === "cards") {
          const source = await select({
            message: "Update card database",
            choices: [...cardSources, back],
          });
          if (source !== "back")
            developerAction(mode, values.cache, source, values.player);
          continue;
        }
        const url =
          mode === "banlist"
            ? await input({
                message: "Official Konami TCG list URL (Enter to go back)",
              })
            : undefined;
        if (mode === "banlist" && !url.trim()) continue;
        developerAction(mode, values.cache, url);
      }
    }
    if (command === "debug") await debugMenu();
    if (command === "tui")
      while (true) {
        try {
          const action = await select({
            message: "YGO Win More",
            choices: [
              { name: "Open site", value: "site" },
              { name: "Open ygolesson", value: "lesson" },
              { name: "Open DB replay", value: "db" },
              { name: "Developer / Debug", value: "debug" },
              { name: "Quit", value: "quit" },
            ],
          });
          if (action === "quit") break;
          if (action === "debug") {
            await debugMenu();
            continue;
          }
          if (action === "site") {
            await site(values.player ?? lessonPlayer, values.cache);
            continue;
          }
          const lesson = action === "lesson";
          const mode = await select({
            message: lesson ? "Open ygolesson" : "Open DB replay",
            choices: [
              {
                name: lesson
                  ? "Search stored lessons"
                  : "Search stored replays",
                value: "search",
              },
              {
                name: lesson
                  ? "Enter a .ygolesson path"
                  : "Paste a DuelingBook link",
                value: "manual",
              },
              ...(!lesson
                ? [{ name: "Convert or export replays", value: "export" }]
                : []),
              back,
            ],
          });
          if (mode === "back") continue;
          if (mode === "export") {
            await exportMenu();
            continue;
          }
          let selected;
          if (mode === "search") {
            const choices = lesson
              ? storedLessons(values.out)
              : storedReplays(sources([library]), values.cache, values.out);
            selected = await search({
              message: lesson
                ? "Find lesson · title, group or objective"
                : "Find replay · opponent, ID or card",
              source: (term) => [...filterChoices(choices, term), back],
            });
            if (selected === "back") continue;
          } else if (lesson) {
            const choice = await search({
              message: "Lesson path · Tab completes folders",
              source: (term) => [
                ...pathChoices(term, cwd),
                { name: "Back", value: null },
              ],
              validate: (v) => !v?.directory || "Tab to enter a directory",
            });
            if (!choice) continue;
            selected = choice.path;
          } else selected = sources([await askLink()])[0];
          if (lesson) openLesson(selected, values.player);
          else await openReplay(selected, values);
        } catch (error) {
          if (error.name === "ExitPromptError") break;
          console.error(error.message);
        }
      }
    if (command === "export") await exportMenu();
    async function exportMenu() {
      while (true) {
        try {
          const mode = await select({
            message: "Replay source",
            choices: [
              { name: "Paste a replay URL", value: "url" },
              { name: "Browse the Toon library", value: "library" },
              { name: "Browse cached recordings", value: "cache" },
              { name: "Open a Markdown list or saved HTML", value: "file" },
              {
                name: "Import a saved view-replay JSON and URL",
                value: "json",
              },
              { name: "Simulated Toon duel · offline", value: "demo" },
              { name: command === "export" ? "Quit" : "Back", value: "quit" },
            ],
          });
          if (mode === "quit") break;
          const job = { ...values, demo: mode === "demo" };
          let links;
          if (job.demo) links = demo;
          else if (mode === "url" || mode === "json") {
            const url = await askLink();
            links = sources([url]);
            if (mode === "json")
              job.json = resolve(
                cwd,
                await input({ message: "Response JSON path", required: true }),
              );
          } else {
            if (mode === "cache") {
              const names = existsSync(job.cache)
                ? readdirSync(job.cache).filter((n) =>
                    /^(?:\d+-)?\d+\.json$/.test(n),
                  )
                : [];
              if (!names.length)
                throw Error("No cached recordings in " + job.cache);
              const known = sources([library]);
              links = names.flatMap((name) => {
                const id = name.slice(0, -5);
                const matches = known.filter((l) => l.id === id);
                return matches.length
                  ? matches
                  : sources(["https://www.duelingbook.com/replay?id=" + id]);
              });
              job.offline = true;
            } else
              links = sources([
                mode === "library"
                  ? library
                  : await input({
                      message: "Source file path",
                      required: true,
                    }),
              ]);
            if (links.length > 1 || mode === "cache")
              links = await checkbox({
                message: "Choose replays",
                required: true,
                choices: links.map((l) => ({
                  name: `[${status(l)}] ${l.opponent} ${l.id} · match ${l.match} from game ${l.game}`,
                  value: l,
                })),
              });
          }
          if (!job.player && !job.art) {
            const action = await select({
              message: "Output",
              choices: [
                { name: "Lessons only", value: "lesson" },
                { name: "Lessons and artwork", value: "art" },
                { name: "Export and play the first game", value: "play" },
                { name: "Back", value: "back" },
              ],
            });
            if (action === "back") continue;
            job.art = action === "art";
            if (action === "play")
              job.player = resolve(
                cwd,
                await input({
                  message: "MDPro3 package directory",
                  default: defaultPlayer,
                }),
              );
          }
          job.out = resolve(
            cwd,
            await input({ message: "Lesson directory", default: job.out }),
          );
          const missing = links.filter((l) => status(l) === "missing");
          if (
            !job.offline &&
            !job.json &&
            !job.demo &&
            missing.length &&
            !(await confirm({
              message: `Open your browser to import ${new Set(missing.map((l) => l.id)).size} recording(s)?`,
            }))
          )
            continue;
          await convert(links, { ...job, exportOnly: true });
        } catch (error) {
          if (error.name === "ExitPromptError") break;
          console.error(error.message);
        }
        if (
          !(await confirm({
            message: "Convert another replay?",
            default: false,
          }))
        )
          break;
      }
    }
  }
} catch (error) {
  if (error.name !== "ExitPromptError") {
    console.error("winmore_cli:", error.message);
    process.exitCode = 1;
  }
}
