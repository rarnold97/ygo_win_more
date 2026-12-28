import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { writeFileSync, existsSync } from "node:fs";
import { readDuel } from "../src/duelingbook/engine.ts";

export async function capture(links, directory, onCapture) {
  const ids = [...new Set(links.map((l) => l.id))];
  let browser, context;
  try {
    for (const [index, id] of ids.entries()) {
      const file = directory + "/" + id + ".json";
      if (existsSync(file)) continue;
      if (!browser && !existsSync(chromium.executablePath())) {
        console.log("Installing Chromium for DuelingBook capture…");
        const install = spawnSync(
          "node_modules/.bin/playwright",
          ["install", "chromium"],
          { stdio: "inherit" },
        );
        if (install.status !== 0)
          throw install.error ?? Error("Chromium installation failed.");
      }
      browser ??= await chromium.launch({ headless: false });
      context ??= await browser.newContext();
      const page = await context.newPage();
      if (onCapture) onCapture(index, ids.length, id);
      else console.log("Complete any verification in Duelingbook for", id);
      const [response] = await Promise.all([
        page.waitForResponse(
          (r) => {
            const url = new URL(r.url());
            return (
              url.protocol === "https:" &&
              (url.hostname === "duelingbook.com" ||
                url.hostname.endsWith(".duelingbook.com")) &&
              url.pathname.endsWith("/view-replay") &&
              url.searchParams.get("id") === id &&
              r.request().method() === "POST"
            );
          },
          { timeout: 180000 },
        ),
        page.goto("https://www.duelingbook.com/replay?id=" + id, {
          waitUntil: "commit",
        }),
      ]);
      if (!response.ok())
        throw Error("Replay request failed with HTTP " + response.status());
      const data = await response.json();
      readDuel(data);
      if (data.duel_id != null && String(data.duel_id) !== id.split("-").at(-1))
        throw Error("Unexpected duel ID.");
      writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
      await page.close();
    }
  } finally {
    await browser?.close();
  }
}
