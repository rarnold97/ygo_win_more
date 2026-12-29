import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  buildCardIndex,
  guideCoverage,
  importCalculatorPackage,
  writeCalculatorPackage,
} from "./calculator-assets.mjs";
import { readCardDatabase } from "./replay-catalog.mjs";

const reference = {
  version: 2,
  cards: [
    {
      id: 101,
      name: "Twin",
      type: "Effect Monster",
      artworkMetadataKnown: true,
      artworkImageIds: [101, 102],
    },
    { id: 106, name: "An unrelated name", type: "Spell Card" },
  ],
};
const content = {
  cards: [{ id: 107, name: "Guide spell", card_type: "Spell" }],
  decks: [{ id: "guide", main: [102, 107], extra: [104], side: [103] }],
};
const face = "103.618d6be5e36e1b61.webp";

test("the passcode index merges verified artwork aliases and keeps unrelated same-name cards apart", () => {
  const cards = buildCardIndex(
    reference,
    content,
    [
      { id: 102, name: "Twin", alias: 101, type: 33 },
      { id: 103, name: "Twin", alias: 0, type: 33 },
      { id: 105, name: "Printed as Twin", alias: 101, type: 33 },
      { id: 106, name: "An unrelated name", alias: 101, type: 2 },
    ],
    { 103: face },
  );
  assert.equal(cards[102].canonicalId, 101);
  assert.equal(cards[102].referenceKey, 101);
  assert.equal(cards[103].canonicalId, 103);
  assert.equal(cards[103].referenceKey, null);
  assert.equal(cards[105].canonicalId, 105);
  assert.equal(cards[106].canonicalId, 106);
  assert.equal(cards[103].faceUrl, `/calculator-assets/faces/${face}`);
  assert.equal(cards[107].name, "Guide spell");
});

test("Extra Deck cards outside reference metadata remain searchable and missing art is explicit", () => {
  const cards = buildCardIndex(
    reference,
    content,
    [
      {
        id: 104,
        name: "Fusion",
        type: 65,
        level: 8,
        attribute: 32,
        race: 8192,
        desc: "Fusion rules",
      },
    ],
    {},
  );
  assert.deepEqual(cards[104], {
    passcode: 104,
    canonicalId: 104,
    name: "Fusion",
    type: "Fusion Monster",
    naturalSection: "extra",
    attribute: "DARK",
    race: "Dragon",
    level: 8,
    atk: null,
    def: null,
    referenceKey: null,
    faceUrl: null,
    faceStatus: "missing",
    text: "Fusion rules",
  });
  assert.deepEqual(guideCoverage(content, cards), {
    deckCount: 1,
    requiredCount: 4,
    coveredCount: 0,
    missing: [
      { passcode: 102, lists: [{ deckId: "guide", section: "main" }] },
      { passcode: 103, lists: [{ deckId: "guide", section: "side" }] },
      { passcode: 104, lists: [{ deckId: "guide", section: "extra" }] },
      { passcode: 107, lists: [{ deckId: "guide", section: "main" }] },
    ],
  });
});

test("local SQLite catalogue includes Extra Deck metadata and separate alternate art IDs", (t) => {
  const dbPath = join(
    mkdtempSync(join(tmpdir(), "calculator-cdb-")),
    "cards.cdb",
  );
  t.after(() => rmSync(join(dbPath, ".."), { recursive: true, force: true }));
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE datas (id INTEGER PRIMARY KEY, alias INTEGER, ot INTEGER, type INTEGER, attribute INTEGER, race INTEGER, level INTEGER, atk INTEGER, def INTEGER);
    CREATE TABLE texts (id INTEGER PRIMARY KEY, name TEXT, desc TEXT);
    INSERT INTO datas VALUES (104,0,11,65,32,8192,8,3000,2500), (105,104,11,65,32,8192,8,3000,2500);
    INSERT INTO texts VALUES (104,'Fusion','Rules'), (105,'Fusion','Rules');
  `);
  db.close();
  const cards = readCardDatabase(dbPath);
  assert.deepEqual(
    cards.map(({ id, alias, type }) => [id, alias, type]),
    [
      [104, 0, 65],
      [105, 104, 65],
    ],
  );
});

test("valid portable fixture imports but corrupted package checksums fail before publication", (t) => {
  const root = mkdtempSync(join(tmpdir(), "calculator-assets-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fixture = join(root, "fixture");
  const destination = join(root, "public", "calculator-assets");
  // A one-pixel WebP is sufficient to exercise the package contract without local cards or fonts.
  const image = Buffer.from(
    "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v3AgAA=",
    "base64",
  );
  const digest = createHash("sha256").update(image).digest("hex");
  const filename = `103.${digest.slice(0, 16)}.webp`;
  mkdirSync(join(fixture, "faces"), { recursive: true });
  writeFileSync(join(fixture, "faces", filename), image);
  const complete = {
    cards: [],
    decks: [{ id: "fixture", main: [103], extra: [], side: [] }],
  };
  const cards = buildCardIndex(
    reference,
    complete,
    [{ id: 103, name: "Twin", type: 33 }],
    { 103: filename },
  );
  writeCalculatorPackage(fixture, reference, complete, cards);
  const fixtureReferenceHash = createHash("sha256")
    .update(readFileSync(join(fixture, "reference.json")))
    .digest("hex");
  assert.throws(
    () => importCalculatorPackage(fixture, destination, complete),
    /pinned reference catalogue/,
  );
  importCalculatorPackage(fixture, destination, complete, fixtureReferenceHash);
  const previous = readFileSync(join(destination, "index.json"));
  assert.equal(JSON.parse(previous).cards[103].faceStatus, "ready");
  assert.throws(
    () =>
      importCalculatorPackage(
        fixture,
        destination,
        content,
        fixtureReferenceHash,
      ),
    /uncovered/,
  );
  writeFileSync(join(fixture, "faces", filename), "corrupted");
  assert.throws(
    () =>
      importCalculatorPackage(
        fixture,
        destination,
        complete,
        fixtureReferenceHash,
      ),
    /checksum.*103/i,
  );
  assert.deepEqual(readFileSync(join(destination, "index.json")), previous);
});

test("zoom data keeps zero stats and excludes Link marker bits from DEF", () => {
  const cards = buildCardIndex(
    reference,
    content,
    [
      { id: 501, type: 33, atk: 0, def: 1800 },
      { id: 502, type: 0x4000021, atk: 1500, def: 5 },
    ],
    {},
  );
  assert.equal(cards[501].atk, 0);
  assert.equal(cards[501].def, 1800);
  assert.equal(cards[502].def, null);
});
