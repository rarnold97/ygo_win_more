import { chromium } from "@playwright/test";
import { writeFileSync, existsSync } from "node:fs";
import { readDuel } from "../src/duelingbook/engine.ts";

export async function capture(links, directory) {
  let browser, context;
  try {
    for (const id of new Set(links.map((l) => l.id))) {
      const file = directory + "/" + id + ".json";
      if (existsSync(file)) continue;
      browser ??= await chromium.launch({ headless: false });
      context ??= await browser.newContext();
      const page = await context.newPage();
      console.log("Complete any verification in Duelingbook for", id);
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
