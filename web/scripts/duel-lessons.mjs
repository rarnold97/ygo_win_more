import { parseArgs } from "node:util";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
} from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { replayCatalog, exportArtwork, output } from "./replay-catalog.mjs";
import { replayLessons, replayLinks } from "../src/duelingbook/lesson.ts";
import { capture } from "./capture-duels.mjs";

const usage = `DuelingBook → .ygolesson

  ./replay tui                     Open the interactive menu (default on a terminal)
  ./replay list [SOURCE ...]       Show library or source links and cache status
  ./replay [convert] SOURCE ...    Convert replay URLs, Markdown lists or saved HTML
  ./replay --demo                  Convert the simulated duel offline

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
const defaultPlayer =
  process.env.MDPRO3_REPLAY_PLAYER ||
  "/Volumes/OSCOO-MD200/Applications/MDPro3 DuelingBook 3D";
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
async function convert(links, values) {
  const { cache, out: dest } = values;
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
  if (!values.offline && !values.json && !values.demo) {
    mkdirSync(cache, { recursive: true });
    try {
      await capture(links, cache);
    } catch (error) {
      console.error(error.message);
      console.error(
        "Capture stopped. Converting cached responses. For a manual capture, save the view-replay response and use --json with one link.",
      );
      failed = true;
    }
  }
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
  for (const link of links) {
    const file = values.demo
      ? "../db_replays/simulated.json"
      : (values.json ?? cache + "/" + link.id + ".json");
    try {
      if (!existsSync(file))
        throw Error(
          "Missing recording " + file + ". Supply --json or capture online.",
        );
      const data = JSON.parse(readFileSync(file, "utf8"));
      for (const doc of replayLessons(data, link, catalog)) {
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
        console.log(
          target,
          doc.graph.nodes.length,
          "steps,",
          doc.graph.nodes.filter((n) => n.presentation.annotation).length,
          "text only",
          inferred,
          "inferred card slots",
        );
      }
    } catch (e) {
      console.error(link.url, e.message);
      failed = true;
    }
  }
  console.log(`Wrote ${written.size} lesson(s) to ${dest}`);
  if ((values.art || values.player) && ids.size) {
    if (!exportArtwork(ids, resolve(dest, "Art")))
      throw Error("Artwork extraction failed.");
  }
  if (app && written.size && !failed) {
    const [first] = written;
    console.log("Launching", first);
    const result = spawnSync(
      app,
      [
        "--lesson",
        first,
        "--lesson-data",
        resolve(dest),
        "-screen-fullscreen",
        "0",
        "-screen-width",
        "1280",
        "-screen-height",
        "800",
        "-logFile",
        resolve(dest, "lesson-player.log"),
      ],
      { stdio: "inherit" },
    );
    if (result.status !== 0)
      throw Error(
        "Could not run replay player. Check the package path and lesson-player.log.",
      );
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
  const command = ["list", "convert", "tui", "help"].includes(positionals[0])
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
  values.cache ??= resolve("../data/cache/duelingbook");
  values.out ??= resolve(values.cache, "lessons");
  if (values.play) values.player ??= resolve(cwd, defaultPlayer);
  const status = (link) =>
    existsSync(resolve(values.cache, link.id + ".json")) ? "cached" : "missing";
  if (values.help || command === "help") console.log(usage);
  else if (command === "list") {
    for (const link of sources(positionals.length ? positionals : [library]))
      console.log([status(link), link.opponent, link.url].join("\t"));
  } else if (command === "convert") {
    if (values.demo && (positionals.length || values.json))
      throw Error("Use --demo without other sources.");
    const links = values.demo ? demo : sources(positionals);
    if (!links.length || (values.json && links.length !== 1))
      throw Error(
        "Supply a replay URL or file. --json requires one link. See ./replay --help.",
      );
    if (!(await convert(links, values))) process.exitCode = 1;
  } else {
    if (!terminal)
      throw Error(
        "The menu requires an interactive terminal. See ./replay --help.",
      );
    if (positionals.length || values.demo || values.json)
      throw Error("Choose the source inside the menu or use convert.");
    const { input, select, checkbox, confirm } =
      await import("@inquirer/prompts");
    console.log(
      "\nDuelingBook → .ygolesson   •   " +
        (values.offline ? "Offline" : "Capture missing recordings in Chromium"),
    );
    while (true) {
      try {
        const mode = await select({
          message: "Replay source",
          choices: [
            { name: "Paste a replay URL", value: "url" },
            { name: "Browse the Toon library", value: "library" },
            { name: "Browse cached recordings", value: "cache" },
            { name: "Open a Markdown list or saved HTML", value: "file" },
            { name: "Import a saved view-replay JSON and URL", value: "json" },
            { name: "Simulated Toon duel · offline", value: "demo" },
            { name: "Quit", value: "quit" },
          ],
        });
        if (mode === "quit") break;
        const job = { ...values, demo: mode === "demo" };
        let links;
        if (job.demo) links = demo;
        else if (mode === "url" || mode === "json") {
          const url = await input({
            message: "DuelingBook URL",
            validate: (v) =>
              (/^https:\/\//i.test(v) && replayLinks(v).length === 1) ||
              "Paste one HTTPS replay link",
          });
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
                : await input({ message: "Source file path", required: true }),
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
            message: `Open Chromium to capture ${new Set(missing.map((l) => l.id)).size} recording(s)?`,
          }))
        )
          continue;
        await convert(links, job);
      } catch (error) {
        if (error.name === "ExitPromptError") break;
        console.error(error.message);
      }
      if (
        !(await confirm({ message: "Convert another replay?", default: false }))
      )
        break;
    }
  }
} catch (error) {
  if (error.name !== "ExitPromptError") {
    console.error("Replay:", error.message);
    process.exitCode = 1;
  }
}
