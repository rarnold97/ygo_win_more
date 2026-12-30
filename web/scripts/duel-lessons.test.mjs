import { DatabaseSync } from "node:sqlite";
import {
  storedLessons,
  storedReplays,
  filterChoices,
  pathChoices,
} from "./launcher-library.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  rmSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const url = "https://www.duelingbook.com/replay?id=1106521-87129533";
const fixture = join(root, "db_replays/simulated.json");
function run(cwd, ...args) {
  return spawnSync(join(root, "winmore_cli"), args, {
    cwd,
    env: {
      ...process.env,
      WINMORE_AUTO_VIEWER: "0",
      LESSON_REPLAY_CACHE: join(cwd, "test-cache"),
    },
    encoding: "utf8",
    timeout: 15000,
  });
}
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "duel test "));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

test("lists library and saved HTML without capture, and reports cache status", (t) => {
  const dir = workspace(t);
  writeFileSync(join(dir, "1106521-87129533.json"), readFileSync(fixture));
  const list = run(dir, "list", "--cache", ".");
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /cached\tToon Variants/);
  assert.match(list.stdout, /missing\tUnchained/);
  assert.match(list.stdout, /&match=2/);
  const html = run(
    dir,
    "list",
    join(root, "db_replays/sample_duelingbook_source_1.html"),
  );
  assert.ok(html.stdout.includes(url));
});

test("demo and manual response use caller-relative paths", (t) => {
  const dir = workspace(t);
  const demo = run(dir, "--demo", "--out", "my lessons");
  assert.equal(demo.status, 0, demo.stderr);
  const doc = JSON.parse(
    readFileSync(join(dir, "my lessons/db-demo-m1-g1.ygolesson")),
  );
  assert.equal(doc.graph.nodes.length, 20);
  assert.doesNotMatch(demo.stderr, /\x1b\[2K/);
  assert.equal(readdirSync(dir).includes("test-cache"), false);
  const manual = run(
    dir,
    "convert",
    url,
    "--json",
    fixture,
    "--out",
    "my lessons",
  );
  assert.equal(manual.status, 0, manual.stderr);
  assert.equal(readdirSync(join(dir, "my lessons")).length, 2);
});

test("offline batch writes overlapping games once and reports missing recordings", (t) => {
  const dir = workspace(t);
  const data = JSON.parse(readFileSync(fixture));
  data.plays.push({ play: "Begin next duel" }, ...data.plays);
  writeFileSync(join(dir, "1106521-87129533.json"), JSON.stringify(data));
  const batch = run(
    dir,
    "--offline",
    "--cache",
    ".",
    url,
    url,
    url + "&game=2",
    url + "9",
  );
  assert.equal(batch.status, 1);
  assert.match(batch.stderr, /Missing recording/);
  assert.match(batch.stdout, /Wrote 2 lesson/);
  assert.equal(readdirSync(join(dir, "lessons")).length, 2);
  const db = new DatabaseSync(join(dir, "index.sqlite3"), { readOnly: true });
  try {
    assert.deepEqual(
      db
        .prepare("SELECT url FROM replay_urls ORDER BY game")
        .all()
        .map((r) => r.url),
      [url, url + "&game=2"],
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM replays").get().n, 1);
  } finally {
    db.close();
  }
});

test("manual conversion saves canonical selectors, filtered moves and preserves open history on repeat", (t) => {
  const dir = workspace(t);
  const cache = join(dir, "test-cache");
  const data = JSON.parse(readFileSync(fixture));
  data.plays.push(
    { play: "Back to RPS" },
    ...data.plays,
    { play: "Begin next duel" },
    ...data.plays,
    { play: "Chat", message: "private chat" },
  );
  writeFileSync(join(dir, "response.json"), JSON.stringify(data));
  const selected = url + "&match=2&game=2";
  const args = [
    "convert",
    selected + "&track=drop",
    "--json",
    "response.json",
    "--out",
    "exports",
  ];
  const first = run(dir, ...args);
  assert.equal(first.status, 0, first.stderr);
  const db = new DatabaseSync(join(cache, "index.sqlite3"));
  try {
    assert.match(first.stdout, /Saved to SQL/);
    const payload = db
      .prepare(
        "SELECT payload FROM replay_lessons WHERE replay_id=? AND match_no=2 AND game=2",
      )
      .get("1106521-87129533").payload;
    const name = "db-1106521-87129533-m2-g2.ygolesson";
    assert.deepEqual(
      JSON.parse(payload),
      JSON.parse(readFileSync(join(dir, "exports", name))),
    );
    assert.doesNotMatch(payload, /private chat/);
    const restored = run(
      dir,
      "convert",
      "--offline",
      selected,
      "--out",
      "restored",
    );
    assert.equal(restored.status, 0, restored.stderr);
    assert.match(restored.stdout, /Loaded from SQL/);
    assert.deepEqual(
      JSON.parse(readFileSync(join(dir, "restored", name))),
      JSON.parse(payload),
    );
    db.exec("UPDATE replays SET opens=3");
    const again = run(dir, ...args);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(
      run(dir, "convert", url + "&match=8", "--json", "response.json").status,
      1,
    );
    assert.deepEqual(
      db
        .prepare("SELECT url FROM replay_urls")
        .all()
        .map((row) => row.url),
      [selected],
    );
    const row = db.prepare("SELECT moves,opens FROM replays").get();
    assert.equal(row.opens, 3);
    assert.doesNotMatch(row.moves, /private chat|Chat/);
    assert.ok(JSON.parse(row.moves).some((m) => m.match === 2 && m.game === 2));
    const results = storedReplays([], cache, join(dir, "unrelated"));
    assert.ok(results.some((item) => item.value.url === selected));
  } finally {
    db.close();
  }
});
test("rejects invalid input without a stack trace or browser", (t) => {
  const dir = workspace(t);
  for (const args of [
    ["--json", fixture, url, url + "9"],
    [url + "&game=0"],
    ["tui"],
    ["--demo", url],
  ]) {
    const result = run(dir, ...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /winmore_cli:/);
    assert.doesNotMatch(result.stderr, /at file:/);
  }
});

test("lesson completion handles spaces, partial paths and unsupported extensions", (t) => {
  const dir = workspace(t);
  const folder = join(dir, "deck one");
  mkdirSync(folder);
  writeFileSync(join(folder, "study.ygolesson"), "{}");
  writeFileSync(join(folder, "study.json"), "{}");
  assert.deepEqual(
    pathChoices("dec", dir).map((c) => c.name),
    ["deck one/"],
  );
  const files = pathChoices("deck one/st", dir);
  assert.deepEqual(
    files.map((c) => c.name),
    ["deck one/study.ygolesson"],
  );
  assert.equal(files[0].value.path, join(folder, "study.ygolesson"));
  assert.equal(pathChoices(folder + "/study.json", dir).length, 0);
  assert.match(
    run(dir, "lesson", "deck one/study.json").stderr,
    /Choose a .ygolesson file/,
  );
  assert.equal(run(dir, "lesson", "deck one/study.ygolesson").status, 1);
});

test("stored lesson search separates notes and passes the selected file to the player", (t) => {
  const dir = workspace(t);
  const choices = storedLessons(dir);
  const ash = filterChoices(choices, "lucina-ash practice").find(
    (c) => !c.draft,
  );
  assert.equal(ash.value, join(root, "data/practice/lucina-ash.ygolesson"));
  const player = join(dir, "MDPro3.app/Contents/MacOS");
  mkdirSync(player, { recursive: true });
  writeFileSync(
    join(player, "MDPro3"),
    '#!/bin/sh\nprintf "PLAYER %s %s\\n" "$2" "$4"\n',
    { mode: 0o755 },
  );
  const result = run(dir, "lesson", ash.value, "--player", ".");
  assert.equal(result.status, 0, result.stderr);
  assert.ok(
    result.stdout.includes("PLAYER " + ash.value + " " + realpathSync(dir)),
  );
  const notes = run(
    dir,
    "lesson",
    choices.find((c) => c.draft).value,
    "--player",
    ".",
  );
  assert.equal(notes.status, 0, notes.stderr);
  assert.match(notes.stdout, /Study notes/);
  assert.doesNotMatch(notes.stdout, /PLAYER/);
});

test("replay picker merges SQLite metadata, cached files, lessons and link selectors", (t) => {
  const dir = workspace(t);
  const db = new DatabaseSync(join(dir, "index.sqlite3"));
  db.exec(
    "CREATE TABLE replays(id TEXT,moves TEXT); CREATE TABLE summaries(id TEXT,data TEXT)",
  );
  db.prepare("INSERT INTO replays VALUES(?,?)").run("1-42", '[{"match":2}]');
  db.prepare("INSERT INTO summaries VALUES(?,?)").run(
    "1-42",
    JSON.stringify({
      player: "Pilot",
      opponent: "Rival",
      cards: ["Toon Kingdom"],
    }),
  );
  db.close();
  writeFileSync(join(dir, "1-42.json"), readFileSync(fixture));
  writeFileSync(join(dir, "2-55.json"), readFileSync(fixture));
  writeFileSync(join(dir, "db-1-42-m2-g1.ygolesson"), "{}");
  const list = storedReplays(
    [
      {
        id: "1-42",
        match: 1,
        game: 1,
        opponent: "Unchained",
        url: "https://www.duelingbook.com/replay?id=1-42",
      },
    ],
    dir,
    dir,
  );
  assert.equal(list.length, 3);
  assert.match(
    filterChoices(list, "pilot UNCHAINED kingdom")[0].name,
    /Cached/,
  );
  assert.equal(
    filterChoices(list, "Rival match=2")[0].value.file,
    join(dir, "db-1-42-m2-g1.ygolesson"),
  );
  assert.equal(filterChoices(list, "2-55").length, 1);
});

test("DB shortcut reuses an exported game offline without launching capture", (t) => {
  const dir = workspace(t);
  const app = join(dir, "MDPro3.app/Contents/MacOS");
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, "MDPro3"), '#!/bin/sh\necho "PLAY $2"\n', {
    mode: 0o755,
  });
  const manual = run(dir, "convert", url, "--json", fixture, "--out", ".");
  assert.equal(manual.status, 0, manual.stderr);
  const play = run(dir, "db", url, "--player", ".", "--offline", "--out", ".");
  assert.equal(play.status, 0, play.stderr);
  assert.match(play.stdout, /PLAY .*db-1106521-87129533-m1-g1.ygolesson/);
  assert.equal(run(dir, "db", "https://example.org").status, 1);
});

test("missing captures keep one searchable bookmark without claiming a conversion", (t) => {
  const dir = workspace(t);
  const cache = join(dir, "test-cache");
  const target =
    "https://www.duelingbook.com/replay?id=1106521-85763322&match=3";
  for (let i = 0; i < 2; i++) {
    const result = run(dir, "convert", "--offline", target);
    assert.match(result.stderr, /Missing recording/);
  }
  const db = new DatabaseSync(join(cache, "index.sqlite3"), { readOnly: true });
  try {
    assert.deepEqual(
      db
        .prepare("SELECT url FROM replay_bookmarks")
        .all()
        .map((r) => r.url),
      [target],
    );
    assert.equal(db.prepare("SELECT COUNT(*) n FROM replay_urls").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM replays").get().n, 0);
  } finally {
    db.close();
  }
  assert.equal(
    storedReplays([], cache, join(cache, "lessons"))[0].value.url,
    target,
  );
});

test("debug cards forwards the source and replay player to uv", (t) => {
  const dir = workspace(t);
  const player = join(dir, "default player");
  writeFileSync(
    join(dir, "uv"),
    "#!/usr/bin/env node\nconsole.log(JSON.stringify(process.argv.slice(2)))\n",
    { mode: 0o755 },
  );
  for (const source of ["mdpro3", "omega"]) {
    const override = source === "omega" ? ["--player", "other player"] : [];
    const result = spawnSync(
      process.execPath,
      ["scripts/duel-lessons.mjs", "debug", "cards", source, ...override],
      {
        cwd: join(root, "web"),
        encoding: "utf8",
        timeout: 15000,
        env: {
          ...process.env,
          PATH: [dir, process.env.PATH].join(":"),
          REPLAY_CWD: dir,
          MDPRO3_REPLAY_PLAYER: player,
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [
      "run",
      "python",
      "-m",
      "yugioh_tools.update_cards",
      source,
      override.length ? join(dir, "other player") : player,
    ]);
  }
});

test("lesson player falls back when Full Deck Studio is absent and honors overrides", (t) => {
  const dir = workspace(t);
  const preload = join(dir, "mock-player.mjs");
  writeFileSync(
    preload,
    `
    import fs from 'node:fs';
    import child from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const original = fs.existsSync;
    fs.existsSync = (path) => String(path).includes('MDPro3.app/Contents/MacOS/MDPro3')
      ? !String(path).includes('MDPro3 Full Deck Studio') || process.env.FULL_STUDIO === '1'
      : original(path);
    child.spawnSync = (app) => { console.log('PLAYER=' + app); return { status: 0 }; };
    syncBuiltinESMExports();
  `,
  );
  const script = join(root, "web/scripts/duel-lessons.mjs");
  const lesson = join(root, "data/practice/tutorial-lucina-peacock.ygolesson");
  for (const [full, override, expected, replay] of [
    ["1", "", "MDPro3 Full Deck Studio", true],
    ["0", "", "MDPro3 DuelingBook 3D", true],
    ["1", join(dir, "custom replay"), "custom replay", true],
    ["0", "", "MDPro3 Lesson Studio"],
    ["1", "", "MDPro3 Full Deck Studio"],
    ["0", join(dir, "chosen"), "chosen"],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        preload,
        "--experimental-strip-types",
        script,
        "lesson",
        replay
          ? join(root, "tests/fixtures/lessons/duelingbook.ygolesson")
          : lesson,
      ],
      {
        cwd: join(root, "web"),
        env: {
          ...process.env,
          FULL_STUDIO: full,
          YGOTOOLS_MDPRO3_ROOT: override,
          MDPRO3_REPLAY_PLAYER: override,
        },
        encoding: "utf8",
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.ok(
      result.stdout.includes(
        `PLAYER=${override || `/Volumes/OSCOO-MD200/Applications/${expected}`}/MDPro3.app/Contents/MacOS/MDPro3`,
      ),
      result.stdout,
    );
  }
});
