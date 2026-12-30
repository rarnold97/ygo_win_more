import { defineConfig } from "@playwright/test";

const real = process.env.DUEL_REAL === "1";
const server = process.env.CALCULATOR_PREVIEW === "1" ? "preview" : "dev";
const port = process.env.REPLAY_TEST_PORT ?? "4173";
const baseURL = real ? "http://127.0.0.1:8765" : `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: real ? "duel.spec.ts" : "**/*.spec.ts",
  testIgnore: real ? undefined : "duel.spec.ts",
  timeout: real ? 120000 : 30000,
  use: { baseURL, headless: true, actionTimeout: 15000 },
  webServer: real
    ? { command: "uv run python -m yugioh_tools.duel", cwd: "..", url: baseURL, reuseExistingServer: false, timeout: 30000, gracefulShutdown: { signal: "SIGINT", timeout: 10000 } }
    : { command: `npm run ${server} -- --strictPort --port ${port}`, url: baseURL, reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === "1", timeout: 30000 },
  workers: 1,
});
