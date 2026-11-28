import { defineConfig } from "@playwright/test";
const port = process.env.REPLAY_TEST_PORT ?? "4173";
export default defineConfig({
  testDir: "./e2e",
  timeout: 30000,
  use: { baseURL: `http://127.0.0.1:${port}`, headless: true },
  webServer: {
    command: `npm run dev -- --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === "1",
    timeout: 30000,
  },
  workers: 1,
});
