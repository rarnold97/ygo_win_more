import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

test("release validator rejects an empty glossary roster", () => {
  const dir = mkdtempSync(join(tmpdir(), "glossary-test-"));
  try {
    const file = join(dir, "content.json");
    writeFileSync(file, JSON.stringify({ cards: [], decks: [] }));
    const result = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/validate-glossary.mjs", file], { encoding: "utf8" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/empty.*roster/i);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("release validator warns about curated cards outside a nonempty roster", () => {
  const dir = mkdtempSync(join(tmpdir(), "glossary-test-"));
  try {
    const file = join(dir, "content.json");
    writeFileSync(file, JSON.stringify({ cards: [{ id: 98978921, name: "Link Spider" }], decks: [{ extra: [98978921] }] }));
    const result = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/validate-glossary.mjs", file], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/curated.*outside.*roster/i);
    expect(result.stderr).toContain("13597785");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
