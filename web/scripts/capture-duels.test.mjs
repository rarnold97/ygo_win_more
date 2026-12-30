import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { capture } from "./capture-duels.mjs";
import { replayLinks, replayLessons } from "../src/duelingbook/lesson.ts";

const url = "https://www.duelingbook.com/replay?id=1106521-85763322&match=3";
const recording = {
  duel_id: 85763322,
  plays: [
    { play: "Start turn", username: "A" },
    { play: "Back to RPS" },
    { play: "Start turn", username: "B" },
    { play: "Back to RPS" },
    { play: "Start turn", username: "A" },
    { play: "Life points", life: 6800, username: "A" },
    { play: "Begin next duel" },
    { play: "Start turn", username: "B" },
  ],
};
function workspace(t) {
  const directory = mkdtempSync(join(tmpdir(), "replay-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("automatic capture validates match 3 and caches the full recording once", async (t) => {
  const directory = workspace(t);
  const links = replayLinks(url + "\n" + url.replace("match=3", "match=2"));
  const opened = [];
  const responses = [
    "not JSON: private clipboard",
    JSON.stringify({ action: "Error", message: "Invalid Token" }),
    JSON.stringify({ ...recording, duel_id: 41 }),
    JSON.stringify({ plays: recording.plays.slice(0, 3) }),
    JSON.stringify(recording),
  ];

  const banners = t.mock.method(console, "log", () => {});
  const browser = {
    response(link) {
      opened.push(link);
      return responses.shift() ?? null;
    },
  };
  for (const reason of [
    /Invalid replay JSON/,
    /returned an error/,
    /different duel/,
    /does not contain match/,
  ]) {
    await assert.rejects(capture(links, directory, undefined, browser), reason);
    assert.deepEqual(readdirSync(directory), []);
  }
  opened.length = 0;
  await capture(links, directory, undefined, browser);
  await capture(links, directory, undefined, browser);
  assert.deepEqual(opened, [url]);
  assert.match(
    banners.mock.calls.flatMap((call) => call.arguments).join(" "),
    /Match 3 · Game 1.*automatically/,
  );
  const file = join(directory, "1106521-85763322.json");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const saved = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(saved, recording);
  const [lesson] = replayLessons(saved, links[0], {});
  assert.equal(lesson.id, "db-1106521-85763322-m3-g1");
  assert.equal(lesson.graph.nodes[1].presentation.life, 6800);
});
test("retains game selector and never caches a cancelled import", async (t) => {
  const directory = workspace(t);
  const game = url + "&game=2";
  const opened = [];
  await assert.rejects(
    capture(replayLinks(game), directory, undefined, {
      response(link) {
        opened.push(link);
        return null;
      },
    }),
    /cancelled/,
  );
  assert.deepEqual(opened, [game]);
  assert.deepEqual(readdirSync(directory), []);
});

test("replay window forwards only a successful matching DuelingBook response", async () => {
  const { runInNewContext } = await import("node:vm");
  const received = [];
  class Request extends EventTarget {
    open() {}
  }
  runInNewContext(
    readFileSync(new URL("./replay-response.js", import.meta.url), "utf8"),
    {
      URL,
      location: new URL(url),
      XMLHttpRequest: Request,
      window: {
        webkit: {
          messageHandlers: {
            replay: {
              postMessage: (value) => received.push(JSON.parse(value)),
            },
          },
        },
      },
    },
  );
  const endpoint =
    "https://www.duelingbook.com/view-replay?id=1106521-85763322";
  for (const [method, path, status, body, responseURL = path] of [
    ["GET", endpoint, 200, recording],
    ["POST", endpoint + "9", 200, recording],
    [
      "POST",
      endpoint.replace("www.duelingbook.com", "example.com"),
      200,
      recording,
    ],
    [
      "POST",
      endpoint,
      200,
      recording,
      "https://example.com/view-replay?id=1106521-85763322",
    ],
    ["POST", endpoint, 403, recording],
    ["POST", endpoint, 200, { action: "Error" }],
    ["POST", endpoint, 200, recording],
  ]) {
    const request = new Request();
    request.open(method, path);
    Object.assign(request, {
      status,
      responseURL,
      responseText: JSON.stringify(body),
    });
    request.dispatchEvent(new Event("load"));
  }
  assert.deepEqual(received, [recording]);
});
