import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import {
  replayCatalog,
  exportArtwork,
  bundles,
  output,
} from "./replay-catalog.mjs";
import { resolve } from "node:path";

const rows = replayCatalog();
if (rows.length) {
  const artIds = new Map();
  for (const { name, id } of rows) {
    const ids = artIds.get(name) ?? [];
    ids.unshift(id);
    artIds.set(name, ids);
  }
  const cards = Object.fromEntries(
    rows.map(({ name, type, id, effect }) => [
      name,
      { type, id, text: (effect ?? "").replace(/\[\/?b\]/g, "") },
    ]),
  );

  const recordings = [
    JSON.parse(readFileSync("src/duelingbook/demo.json", "utf8")),
  ];
  const cache = "../data/cache/duelingbook";
  if (existsSync(cache)) {
    for (const file of readdirSync(cache).filter((name) =>
      /^\d+(?:-\d+)?\.json$/.test(name),
    )) {
      recordings.push(JSON.parse(readFileSync(cache + "/" + file, "utf8")));
    }
  }
  const names = new Set(
    recordings.flatMap((recording) =>
      (recording.plays ?? []).map((play) => play.card?.name),
    ),
  );
  const artFolders = ["replay-art", "generated/art"];
  const availableArt = (name) =>
    (artIds.get(name) ?? [])
      .flatMap((id) =>
        artFolders.map((folder) => "/" + folder + "/" + id + ".jpg"),
      )
      .find((path) => existsSync("public" + path));
  const ids = [...names]
    .filter((name) => !availableArt(name))
    .flatMap((name) => artIds.get(name) ?? []);
  if (ids.length && existsSync(resolve("..", bundles))) {
    if (!exportArtwork(ids, "public/replay-art"))
      console.warn("Replay artwork extraction failed.");
  }
  for (const [name, card] of Object.entries(cards)) {
    card.art = availableArt(name);
  }
  writeFileSync(output, JSON.stringify(cards));
  console.log(
    "Indexed",
    Object.keys(cards).length,
    "Omega card names for replays.",
  );
} else if (!existsSync(output)) {
  console.warn("Omega database unavailable. Using the demo card types only.");
  writeFileSync(output, "{}");
}
