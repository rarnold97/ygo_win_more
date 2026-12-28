import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bundles, database, exportArtwork, replayCatalog } from "./replay-catalog.mjs";

const contentPath = "public/generated/content.json";
const catalogPath = "public/generated/lessons/catalog.json";
const directory = "public/generated/art";
const imageExists = (id) => existsSync(`${directory}/${id}.jpg`);

if (existsSync(contentPath)) {
  const content = JSON.parse(readFileSync(contentPath, "utf8"));
  const cards = new Map(content.cards.map(({ id, name }) => [id, name]));
  if (existsSync(catalogPath)) {
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    for (const { passcode, name } of catalog.cards) {
      if (!cards.has(passcode)) cards.set(passcode, name);
    }
  }
  const missing = new Set([...cards.keys()].filter((id) => !imageExists(id)));
  const alternatives = new Map();
  if (missing.size && existsSync(resolve("..", bundles))) {
    const names = new Set([...missing].map((id) => cards.get(id)));
    const player = process.env.YGOTOOLS_MDPRO3_ROOT;
    const databasePath = [
      process.env.MDPRO_CARD_DB,
      player && resolve("..", player, "Data/locales/en-US/cards.cdb"),
      resolve("../extern/MDPro3/Data/locales/en-US/cards.cdb"),
      resolve("..", database),
    ].find((path) => path && existsSync(path));
    for (const { name, id } of databasePath ? replayCatalog(databasePath) : []) {
      if (!names.has(name)) continue;
      if (!alternatives.has(name)) alternatives.set(name, []);
      alternatives.get(name).push(id);
    }
    const ids = [...missing, ...[...alternatives.values()].flat()];
    if (!exportArtwork(ids, directory)) console.warn("Could not prepare all local card artwork.");
  }

  const index = {};
  for (const [id, name] of cards) {
    const source = imageExists(id) ? id : alternatives.get(name)?.find(imageExists);
    if (source !== undefined) index[id] = source;
  }
  mkdirSync(directory, { recursive: true });
  const staged = `${directory}/index.${process.pid}.tmp`;
  writeFileSync(staged, JSON.stringify(index));
  renameSync(staged, `${directory}/index.json`);
  console.log(`Prepared local artwork for ${Object.keys(index).length} of ${cards.size} site cards.`);
}
