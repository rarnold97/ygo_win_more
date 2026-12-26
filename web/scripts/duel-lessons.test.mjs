import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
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
  return spawnSync(join(root, "replay"), args, {
    cwd,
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
    assert.match(result.stderr, /Replay:/);
    assert.doesNotMatch(result.stderr, /at file:/);
  }
});
