import { readFileSync } from "node:fs";
import { validateAuthoredReplays } from "./validate-replays.ts";

try {
  const path =
    process.argv[2] ??
    new URL("../public/generated/replays.json", import.meta.url);
  validateAuthoredReplays(JSON.parse(readFileSync(path, "utf8")));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
