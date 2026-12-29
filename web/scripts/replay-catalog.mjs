import { spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const config = ["config.local.json", "config.example.json"]
  .map((name) => resolve(root, name)).find(existsSync);
export const { database, bundles } = JSON.parse(readFileSync(config, "utf8"));
export const output = "public/replay-frames.json";
function openCardDatabase(path) {
  if (!existsSync(path)) return null;
  const fd = openSync(path, "r");
  const header = Buffer.alloc(16);
  try {
    readSync(fd, header);
  } finally {
    closeSync(fd);
  }
  if (header.toString() !== "SQLite format 3\0") return null;
  return new DatabaseSync(path, { readOnly: true });
}

export function readCardDatabase(path) {
  const db = openCardDatabase(path);
  if (!db) return [];
  try {
    return db.prepare(`
      SELECT datas.id, alias, type, attribute, race, level, atk, def, name, texts.desc
      FROM datas JOIN texts USING(id)
      WHERE ot & 3 != 0 ORDER BY datas.id
    `).all();
  } finally {
    db.close();
  }
}

export function replayCatalog(
  path = process.env.MDPRO_CARD_DB ?? resolve("..", database),
) {
  const db = openCardDatabase(path);
  if (!db) {
    if (existsSync(path)) console.warn(
      "Card database is not a SQLite file. Checking the existing replay index.",
    );
    return [];
  }
  try {
    return db
      .prepare(
        "SELECT name, type, texts.id, texts.desc AS effect FROM texts JOIN datas USING(id) WHERE ot & 3 != 0 ORDER BY (ot & 2), (alias = 0), texts.id DESC",
      )
      .all();
  } finally {
    db.close();
  }
}

export function exportArtwork(ids, directory) {
  const result = spawnSync(
    "uv",
    [
      "run",
      "python",
      "-c",
      "from pathlib import Path; import sys; from yugioh_tools.omega import export_art; print(export_art(Path(sys.argv[1]), set(map(int, sys.argv[3:])), Path(sys.argv[2])))",
      bundles,
      resolve(directory),
      ...Array.from(new Set(ids), String),
    ],
    { cwd: "..", stdio: "inherit" },
  );
  return result.status === 0;
}
