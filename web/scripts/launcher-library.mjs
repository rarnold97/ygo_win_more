import {
  existsSync,
  globSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { homedir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { parseLesson } from "../src/lessons/document.ts";
import { replayLinks } from "../src/duelingbook/lesson.ts";

export function readLesson(path) {
  if (!/\.ygolesson$/i.test(path)) throw Error("Choose a .ygolesson file.");
  const info = statSync(path);
  if (!info.isFile() || info.size > 1048576)
    throw Error("Expected a lesson file up to 1 MiB.");
  const doc = parseLesson(readFileSync(path));
  // Replay annotations are valid playback steps even when a slot is unresolved.
  const replay = doc.setup.rules === "duelingbook-replay-v1";
  const draft = !replay && doc.graph.nodes.some((n) => n.unresolved);
  return { doc, draft, replay };
}

export function pathChoices(term = "", cwd = process.cwd()) {
  const prefix = term.slice(0, term.lastIndexOf("/") + 1);
  const fragment = term.slice(prefix.length).toLowerCase();
  const directory = resolve(cwd, prefix.replace(/^~\//, homedir() + "/"));
  const choices = [];
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code))
      return [];
    throw error;
  }
  for (const entry of entries) {
    if (
      !entry.name.toLowerCase().startsWith(fragment) ||
      (entry.name.startsWith(".") && !fragment.startsWith("."))
    )
      continue;
    const path = resolve(directory, entry.name);
    let info = entry;
    if (entry.isSymbolicLink())
      info = statSync(path, { throwIfNoEntry: false });
    if (
      !info ||
      !(
        info.isDirectory() ||
        (info.isFile() && /\.ygolesson$/i.test(entry.name))
      )
    )
      continue;
    choices.push({
      name: prefix + entry.name + (info.isDirectory() ? "/" : ""),
      value: { path, directory: info.isDirectory() },
    });
  }
  return choices;
}

export function storedLessons(out) {
  const choices = [];
  const root = resolve(import.meta.dirname, "../..");
  const paths = new Set([
    resolve(root, "engine/mdpro3/examples/herald-nibiru.ygolesson"),
    ...globSync("data/practice/**/*.ygolesson", { cwd: root }).map((p) =>
      resolve(root, p),
    ),
    ...globSync("**/*.ygolesson", { cwd: out }).map((p) => resolve(out, p)),
  ]);
  for (const path of paths) {
    try {
      const { doc, draft } = readLesson(path);
      const group = basename(dirname(path));
      choices.push({
        name: `[${draft ? "Notes" : group}] ${doc.title} · ${doc.id}`,
        description: doc.objective,
        value: path,
        draft,
        keywords: group + " " + doc.objective,
      });
    } catch (error) {
      console.warn("Skipping", path, error.message);
    }
  }
  return choices.sort(
    (a, b) => Number(a.draft) - Number(b.draft) || a.name.localeCompare(b.name),
  );
}

export function storedReplays(links, cache, out) {
  const entries = new Map();
  const add = (link, extra = {}) => {
    const key = link.id + "-m" + link.match + "-g" + link.game;
    entries.set(key, { ...link, ...entries.get(key), ...extra });
  };
  for (const link of links) add(link);
  const index = resolve(cache, "index.sqlite3");
  if (existsSync(index)) {
    const db = new DatabaseSync(index, { readOnly: true });
    try {
      // Indexes created before URL tracking have only moves and summaries.
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='replay_bookmarks'",
          )
          .get()
      ) {
        for (const { url } of db
          .prepare("SELECT url FROM replay_bookmarks")
          .iterate()) {
          const [link] = replayLinks(url);
          if (link) add(link);
        }
      }
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='replay_lessons'",
          )
          .get()
      ) {
        for (const row of db
          .prepare("SELECT replay_id,match_no,game FROM replay_lessons")
          .iterate()) {
          const [link] = replayLinks(
            `https://www.duelingbook.com/replay?id=${row.replay_id}&match=${row.match_no}&game=${row.game}`,
          );
          if (link) add(link, { inSQL: true });
        }
      }
      const selections = new Map();
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='replay_urls'",
          )
          .get()
      ) {
        for (const { url } of db
          .prepare("SELECT url FROM replay_urls ORDER BY converted_at DESC")
          .iterate()) {
          const [link] = replayLinks(url);
          if (!link) continue;
          if (!selections.has(link.id)) selections.set(link.id, []);
          selections.get(link.id).push(link);
        }
      }
      for (const row of db
        .prepare(
          "SELECT r.id,s.data,r.moves FROM replays r LEFT JOIN summaries s ON r.id=s.id",
        )
        .iterate()) {
        if (!/^(?:\d+-)?\d+$/.test(row.id)) continue;
        const summary = JSON.parse(row.data) ?? {};
        const moves = JSON.parse(row.moves);
        const matches = new Set([
          1,
          ...moves
            .map((m) => m.match)
            .filter((n) => Number.isSafeInteger(n) && n > 0),
        ]);
        const recorded = selections.get(row.id) ?? [];
        for (const match of matches) {
          if (recorded.some((l) => l.match === match && l.game === 1)) continue;
          recorded.push(
            ...replayLinks(
              `https://www.duelingbook.com/replay?id=${row.id}&match=${match}`,
            ),
          );
        }
        for (const link of recorded) {
          add(link, {
            players: [summary.player, summary.opponent]
              .filter(Boolean)
              .join(" vs "),
            cards: summary.cards?.join(" "),
            indexed: true,
          });
        }
      }
    } catch (error) {
      console.warn("Could not read replay index:", error.message);
    } finally {
      db.close();
    }
  }
  if (existsSync(cache))
    for (const name of readdirSync(cache)) {
      if (!/^(?:\d+-)?\d+\.json$/.test(name)) continue;
      add(
        replayLinks(
          "https://www.duelingbook.com/replay?id=" + name.slice(0, -5),
        )[0],
      );
    }
  for (const name of globSync("db-*.ygolesson", { cwd: out })) {
    const match = /^db-((?:\d+-)?\d+|demo)-m(\d+)-g(\d+)\.ygolesson$/.exec(
      name,
    );
    if (!match) continue;
    const [, id, m, g] = match;
    const link =
      id === "demo"
        ? { id, match: 1, game: 1, opponent: "Simulated Toon duel" }
        : replayLinks(
            `https://www.duelingbook.com/replay?id=${id}&match=${m}&game=${g}`,
          )[0];
    if (link) add(link, { file: resolve(out, name) });
  }
  return [...entries.values()].map((link) => {
    const state = link.file
      ? "Lesson"
      : link.inSQL
        ? "SQL lesson"
        : existsSync(resolve(cache, link.id + ".json"))
          ? "Cached"
          : link.indexed
            ? "Indexed · online"
            : "Online";
    return {
      name: `[${state}] ${link.players || link.opponent || "DuelingBook"} · ${link.id} · match ${link.match} game ${link.game}`,
      keywords: [link.opponent, link.cards, link.url].join(" "),
      value: link,
    };
  });
}

export function filterChoices(choices, term = "") {
  const words = term.toLowerCase().trim().split(/\s+/);
  return choices.filter((c) => {
    const label = (c.name + " " + (c.keywords ?? "")).toLowerCase();
    return words.every((word) => label.includes(word));
  });
}
