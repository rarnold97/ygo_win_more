import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { capture } from "./capture-duels.mjs";
import { replayLinks, replayLessons } from "../src/duelingbook/lesson.ts";

test("cache only the selected POST response once for two links", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "replay-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext();
  t.mock.method(chromium, "launch", async () => browser);
  t.mock.method(browser, "newContext", async () => context);
  const links = replayLinks(
    "https://www.duelingbook.com/replay?id=1-42 https://www.duelingbook.com/replay?id=1-42&match=2",
  );
  let visits = 0;
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, "https://www.duelingbook.com");
    if (url.pathname === "/replay") {
      visits++;
      await route.fulfill({
        contentType: "text/html",
        body: `<script>
        fetch("/view-replay?id=1-41",{method:"POST"});
        fetch("/view-replay?id=1-42");
        fetch("/view-replay?id=1-42",{method:"POST"});
      </script>`,
      });
    } else if (
      url.searchParams.get("id") === "1-42" &&
      route.request().method() === "POST"
    ) {
      await route.fulfill({
        json: {
          duel_id: 42,
          plays: [
            { play: "Start turn", username: "A" },
            { play: "Back to RPS" },
            { play: "Start turn", username: "B" },
            { play: "Life points", life: 6800, username: "B" },
          ],
        },
      });
    } else await route.fulfill({ json: { action: "Error" } });
  });
  await capture(links, directory);
  await capture(links, directory);
  assert.equal(visits, 1);
  const file = join(directory, "1-42.json");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const response = JSON.parse(readFileSync(file, "utf8"));
  const [lesson] = replayLessons(response, links[1], {});
  assert.equal(lesson.graph.nodes[1].presentation.life, 6800);
});
