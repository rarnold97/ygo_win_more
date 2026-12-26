import { capture } from "./capture-duels.mjs";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { parseLinks, readDuel, study } from "../src/duelingbook/engine.ts";

const links = parseLinks(readFileSync("../db_replays/toon_vs_meta.md", "utf8"));
const directory = "../data/cache/duelingbook";
mkdirSync(directory, { recursive: true });
try {
  if (process.argv.includes("--capture") && !process.argv.includes("--offline"))
    await capture(links, directory);
} finally {
  const duels = {};
  for (const id of new Set(links.map((l) => l.id))) {
    const file = directory + "/" + id + ".json";
    if (existsSync(file))
      duels[id] = readDuel(JSON.parse(readFileSync(file, "utf8")));
  }
  const { report, repeated } = study(links, duels);
  if (report.length)
    writeFileSync(
      directory + "/study.json",
      JSON.stringify({ repeated, report }, null, 2),
      { mode: 0o600 },
    );
  console.log(
    report.length,
    "links analyzed,",
    repeated.length,
    "recurring action pairs.",
  );
}
