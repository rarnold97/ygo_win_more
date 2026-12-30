import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readDuel } from "../src/duelingbook/engine.ts";

const desktop = {
  response(url) {
    if (process.platform !== "darwin")
      throw Error(
        "Automatic capture requires macOS. Use --json FILE to import a saved response.",
      );
    const directory = mkdtempSync(resolve(tmpdir(), "winmore-replay-"));
    try {
      const executable = resolve(directory, "ReplayWindow");
      const build = spawnSync(
        "/usr/bin/clang",
        [
          "-fobjc-arc",
          "-framework",
          "Cocoa",
          "-framework",
          "WebKit",
          fileURLToPath(new URL("./replay-window.m", import.meta.url)),
          "-o",
          executable,
        ],
        { encoding: "utf8" },
      );
      if (build.status !== 0)
        throw Error(
          "Could not build the replay window. Install Xcode Command Line Tools. " +
            (build.error?.message ?? build.stderr),
        );
      const result = spawnSync(
        executable,
        [url, fileURLToPath(new URL("./replay-response.js", import.meta.url))],
        {
          encoding: "utf8",
          maxBuffer: 9 * 1024 * 1024,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      if (result.status === 2) return null;
      if (result.status !== 0)
        throw Error(
          result.error?.message ||
            result.stderr.trim() ||
            "Replay window closed unexpectedly.",
        );
      return result.stdout;
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
};

export async function capture(links, directory, onCapture, browser = desktop) {
  const pending = new Map();
  for (const link of links) {
    if (
      !pending.has(link.id) &&
      !existsSync(resolve(directory, link.id + ".json"))
    )
      pending.set(link.id, link);
  }
  let index = 0;
  for (const link of pending.values()) {
    const { id, url } = link;
    onCapture?.(index++, pending.size, id);
    console.log(
      "DuelingBook · " + id + " · Match " + link.match + " · Game " + link.game,
    );
    console.log(
      "Complete verification in the replay window. Import continues automatically. Close the window to cancel.",
    );
    const raw = await browser.response(url);
    if (raw === null) throw Error("Capture cancelled.");
    let data;
    try {
      data = JSON.parse(raw);
      if (data?.action === "Error")
        throw Error(
          "DuelingBook returned an error. Please retry verification.",
        );
      const moves = readDuel(data);
      if (
        (data.duel_id ?? data.id) != null &&
        String(data.duel_id ?? data.id) !== id.split("-").at(-1)
      )
        throw Error("The response belongs to a different duel.");
      if (
        !moves.some(
          (move) => move.match === link.match && move.game === link.game,
        )
      )
        throw Error(
          `Response does not contain match ${link.match}, game ${link.game}. Check the selected recording.`,
        );
    } catch (error) {
      const reason =
        error instanceof SyntaxError ? "Invalid replay JSON." : error.message;
      throw Error(reason);
    }
    writeFileSync(resolve(directory, id + ".json"), JSON.stringify(data), {
      mode: 0o600,
      flag: "wx",
    });
  }
}
