import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundles, database, readCardDatabase } from "./replay-catalog.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const packageVersion = 1;
// SHA-256 of the catalogue blob in engine revision be0088a303abca2df5b4478fb63b1957c10c9447.
const pinnedReferenceHash =
  "2afac1c12bbc5ae931737f44eacd3431a8e9bb4547a091d7e4b20140b2da93e4";
const facePrefix = "/calculator-assets/faces/";
const faceName = /^\d+\.[0-9a-f]{16}\.webp$/;
const attributes = {
  1: "EARTH",
  2: "WATER",
  4: "FIRE",
  8: "WIND",
  16: "LIGHT",
  32: "DARK",
  64: "DIVINE",
};
const races = [
  "Warrior",
  "Spellcaster",
  "Fairy",
  "Fiend",
  "Zombie",
  "Machine",
  "Aqua",
  "Pyro",
  "Rock",
  "Winged Beast",
  "Plant",
  "Insect",
  "Thunder",
  "Dragon",
  "Beast",
  "Beast-Warrior",
  "Dinosaur",
  "Fish",
  "Sea Serpent",
  "Reptile",
  "Psychic",
  "Divine-Beast",
  "Creator God",
  "Wyrm",
  "Cyberse",
  "Illusion",
];
const subtype = {
  0x10: "Normal",
  0x20: "Effect",
  0x40: "Fusion",
  0x80: "Ritual",
  0x2000: "Synchro",
  0x800000: "XYZ",
  0x4000000: "Link",
};
const extraTypes = 0x40 | 0x2000 | 0x800000 | 0x4000000;
const extraNames = /\b(fusion|synchro|xyz|link)\b/i;
const sections = ["main", "extra", "side"];
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, data) =>
  writeFileSync(path, JSON.stringify(data) + "\n");
const hash = (data) => createHash("sha256").update(data).digest("hex");
const positiveId = (id) =>
  Number.isSafeInteger(id) && id > 0 && id <= 0xffffffff;

// Published guide IDs retained for export. The cited printings in content.sources
// and the local simulator records identify the intended cards unambiguously.
const guidePasscodes = [
  [4227116, 4227096, "toon-db-4227116", "Mistaken Arrest"],
  [60303265, 60303245, "toon-db-60303265", "Salamangreat Almiraj"],
];

function artAliases(referenceCards, generatedCards, databaseCards) {
  const aliases = new Map();
  for (const [id, card] of databaseCards) {
    const target = databaseCards.get(card.alias);
    // Simulator aliases also model "always treated as" rules and tokens.
    if (
      target &&
      id !== target.id &&
      card.name === target.name &&
      card.type === target.type &&
      card.level === target.level &&
      card.race === target.race &&
      card.attribute === target.attribute &&
      card.atk === target.atk &&
      card.def === target.def
    )
      aliases.set(id, target.id);
  }
  for (const [id, card] of generatedCards) {
    if (positiveId(card.alias_of) && card.alias_of !== id)
      aliases.set(id, card.alias_of);
  }
  for (const [id, card] of referenceCards) {
    if (!card.artworkMetadataKnown) continue;
    const canonical = card.canonicalCardId ?? id;
    for (const imageId of [id, ...(card.artworkImageIds ?? [])]) {
      if (!positiveId(imageId) || imageId === canonical) continue;
      const occupied =
        referenceCards.get(imageId)?.name ?? databaseCards.get(imageId)?.name;
      if (!occupied || occupied === card.name) aliases.set(imageId, canonical);
    }
  }
  for (const [guideId, realId, source, name] of guidePasscodes) {
    const guide = generatedCards.get(guideId);
    if (
      !databaseCards.has(guideId) &&
      guide?.name === name &&
      guide.sources.includes(source) &&
      databaseCards.get(realId)?.name === name
    )
      aliases.set(guideId, realId);
  }
  return aliases;
}

export function buildCardIndex(reference, content, databaseRows, faces) {
  const referenceCards = new Map(
    reference.cards.map((card) => [card.id, card]),
  );
  const generatedCards = new Map(content.cards.map((card) => [card.id, card]));
  const databaseCards = new Map(databaseRows.map((card) => [card.id, card]));
  const aliases = artAliases(referenceCards, generatedCards, databaseCards);
  const ids = new Set([
    ...referenceCards.keys(),
    ...generatedCards.keys(),
    ...databaseCards.keys(),
    ...aliases.keys(),
    ...content.decks.flatMap((deck) =>
      sections.flatMap((section) => deck[section]),
    ),
  ]);
  const canonicalByPasscode = new Map();
  const faceByIdentity = new Map();
  for (const id of ids) {
    if (!positiveId(id)) continue;
    let canonicalId = id;
    const visited = new Set();
    while (aliases.has(canonicalId) && !visited.has(canonicalId)) {
      visited.add(canonicalId);
      canonicalId = aliases.get(canonicalId);
    }
    if (
      visited.has(canonicalId) ||
      !(
        referenceCards.has(canonicalId) ||
        generatedCards.has(canonicalId) ||
        databaseCards.has(canonicalId)
      )
    )
      canonicalId = id;
    canonicalByPasscode.set(id, canonicalId);
    if (faces[id] && (!faceByIdentity.has(canonicalId) || id === canonicalId))
      faceByIdentity.set(canonicalId, faces[id]);
  }

  const cards = {};
  for (const [passcode, canonicalId] of canonicalByPasscode) {
    const ref = referenceCards.get(canonicalId) ?? referenceCards.get(passcode);
    const generated =
      generatedCards.get(passcode) ?? generatedCards.get(canonicalId);
    const local = databaseCards.get(passcode) ?? databaseCards.get(canonicalId);
    const flags = local?.type ?? 0;
    const monster = Boolean(flags & 1);
    const base = Object.keys(subtype)
      .map(Number)
      .reverse()
      .find((flag) => flags & flag);
    const localType = monster
      ? [subtype[base], flags & 0x1000000 ? "Pendulum" : "", "Monster"]
          .filter(Boolean)
          .join(" ")
      : flags & 2
        ? "Spell Card"
        : flags & 4
          ? "Trap Card"
          : null;
    const type = ref?.type ?? localType ?? generated?.card_type ?? null;
    const extra =
      Boolean(flags & extraTypes) ||
      extraNames.test(type ?? "") ||
      ["rank", "link"].includes(generated?.stat_kind);
    const face =
      faces[passcode] ?? faces[canonicalId] ?? faceByIdentity.get(canonicalId);
    cards[passcode] = {
      passcode,
      canonicalId,
      name:
        ref?.name ??
        generated?.name ??
        local?.name ??
        `Unknown card ${passcode}`,
      type,
      attribute:
        ref?.attribute ??
        attributes[local?.attribute] ??
        generated?.attribute ??
        null,
      race:
        ref?.race ??
        (monster && local?.race ? races[Math.log2(local.race)] : null) ??
        null,
      level:
        ref?.level ??
        ref?.linkVal ??
        (monster ? local.level & 255 : null) ??
        generated?.level ??
        null,
      atk: monster ? (local.atk ?? null) : null,
      def: monster && !(flags & 0x4000000) ? (local.def ?? null) : null,
      naturalSection: type ? (extra ? "extra" : "main") : null,
      referenceKey: ref?.id ?? null,
      faceUrl: face ? facePrefix + face : null,
      faceStatus: face ? "ready" : "missing",
      text: generated?.text ?? local?.desc?.replaceAll("\r\n", "\n") ?? null,
    };
  }
  return cards;
}

export function guideCoverage(content, cards) {
  const passcodes = new Map();
  for (const deck of content.decks) {
    for (const section of sections) {
      for (const passcode of new Set(deck[section])) {
        if (!passcodes.has(passcode)) passcodes.set(passcode, []);
        passcodes.get(passcode).push({ deckId: deck.id, section });
      }
    }
  }
  const missing = [...passcodes]
    .sort(([left], [right]) => left - right)
    .filter(([passcode]) => cards[passcode]?.faceStatus !== "ready")
    .map(([passcode, lists]) => ({ passcode, lists }));
  return {
    deckCount: content.decks.length,
    requiredCount: passcodes.size,
    coveredCount: passcodes.size - missing.length,
    missing,
  };
}

export function writeCalculatorPackage(directory, reference, content, cards) {
  const referencePath = join(directory, "reference.json");
  if (Buffer.isBuffer(reference)) writeFileSync(referencePath, reference);
  else writeJson(referencePath, reference);
  const coverage = guideCoverage(content, cards);
  writeJson(join(directory, "coverage.json"), {
    ...coverage,
    searchableCount: Object.keys(cards).length,
    missingFaces: Object.values(cards)
      .filter((card) => card.faceStatus === "missing")
      .map((card) => card.passcode),
  });
  const files = new Set(["reference.json", "coverage.json"]);
  for (const card of Object.values(cards)) {
    if (card.faceUrl)
      files.add(`faces/${card.faceUrl.slice(facePrefix.length)}`);
  }
  const checksums = Object.fromEntries(
    [...files]
      .sort()
      .map((file) => [file, hash(readFileSync(join(directory, file)))]),
  );
  writeJson(join(directory, "index.json"), {
    version: packageVersion,
    cards,
    checksums,
  });
  writeFileSync(
    join(directory, "index.sha256"),
    hash(readFileSync(join(directory, "index.json"))) + "\n",
  );
}

export function importCalculatorPackage(
  source,
  destination,
  content,
  referenceHash = pinnedReferenceHash,
) {
  if (
    existsSync(destination) &&
    realpathSync(destination) === realpathSync(source)
  ) {
    throw new Error(
      "CALCULATOR_ASSETS_DIR must differ from the published web/public/calculator-assets directory.",
    );
  }
  mkdirSync(dirname(destination), { recursive: true });
  const stage = mkdtempSync(join(dirname(destination), ".calculator-stage-"));
  const stagedPackage = join(stage, "new");
  mkdirSync(join(stagedPackage, "faces"), { recursive: true });
  try {
    // Validate the copied snapshot before swapping the live directory.
    for (const file of ["index.json", "index.sha256"])
      copyFileSync(join(source, file), join(stagedPackage, file));
    const indexData = readFileSync(join(stagedPackage, "index.json"));
    if (
      hash(indexData) !==
      readFileSync(join(stagedPackage, "index.sha256"), "utf8").trim()
    )
      throw new Error("Calculator index checksum mismatch.");
    const { version, checksums, cards } = JSON.parse(indexData);
    if (
      version !== packageVersion ||
      !cards ||
      Array.isArray(cards) ||
      !checksums
    )
      throw new Error("Unsupported calculator asset package.");
    if (checksums["reference.json"] !== referenceHash) {
      throw new Error(
        "Calculator package does not match the pinned reference catalogue.",
      );
    }
    const files = new Set(["reference.json", "coverage.json"]);
    for (const [key, card] of Object.entries(cards)) {
      const filename = card.faceUrl?.slice(facePrefix.length);
      if (
        !positiveId(card.passcode) ||
        key !== String(card.passcode) ||
        !positiveId(card.canonicalId) ||
        typeof card.name !== "string" ||
        (card.faceStatus === "ready"
          ? !(card.faceUrl?.startsWith(facePrefix) && faceName.test(filename))
          : card.faceStatus !== "missing" || card.faceUrl !== null)
      ) {
        throw new Error(`Invalid calculator card entry ${key}.`);
      }
      if (filename) files.add(`faces/${filename}`);
    }
    if (Object.keys(checksums).length !== files.size)
      throw new Error("Calculator file manifest does not match the index.");
    for (const file of files) {
      if (!/^[0-9a-f]{64}$/.test(checksums[file]))
        throw new Error(`Missing calculator checksum for ${file}.`);
      const path = join(stagedPackage, file);
      const sourceFile = join(source, file);
      if (!lstatSync(sourceFile).isFile())
        throw new Error(`Invalid calculator package file ${file}.`);
      copyFileSync(sourceFile, path);
      const data = readFileSync(path);
      if (hash(data) !== checksums[file])
        throw new Error(`Calculator checksum mismatch for ${file}.`);
      if (
        file.startsWith("faces/") &&
        (data.toString("ascii", 0, 4) !== "RIFF" ||
          data.toString("ascii", 8, 12) !== "WEBP" ||
          file.split(".")[1] !== checksums[file].slice(0, 16))
      ) {
        throw new Error(`Invalid calculator face ${file}.`);
      }
    }
    const coverage = guideCoverage(content, cards);
    if (coverage.deckCount === 0 || coverage.requiredCount === 0)
      throw new Error("Calculator release requires generated guide lists.");
    if (coverage.missing.length)
      throw new Error(
        `Calculator guide passcodes uncovered: ${coverage.missing.map(({ passcode, lists }) => `${passcode} (${lists.map(({ deckId, section }) => `${deckId}/${section}`).join(", ")})`).join("; ")}.`,
      );

    const previous = join(stage, "previous");
    if (existsSync(destination)) renameSync(destination, previous);
    try {
      renameSync(stagedPackage, destination);
    } catch (error) {
      if (existsSync(previous)) renameSync(previous, destination);
      throw error;
    }
    return coverage;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function prepareCalculatorAssets() {
  const destination = resolve(root, "web/public/calculator-assets");
  const dataFile = resolve(root, "web/public/generated/content.json");
  const required = !process.argv.includes("--if-configured");
  const cached = resolve(root, ".cache/calculator-assets/package-v1");
  const input =
    process.env.CALCULATOR_ASSETS_DIR ||
    (process.argv.includes("--release") && existsSync(cached)
      ? cached
      : undefined);
  const template =
    process.env.CALCULATOR_TEMPLATE ??
    resolve(root, "card_templates/S10 Proxy Template DX (9558able).psd");
  const fonts =
    process.env.CALCULATOR_FONTS ??
    resolve(root, "card_templates/S10 Fonts/s10_fonts_by_9558able_ddy8atu");
  const dbPaths = [
    process.env.MDPRO_CARD_DB,
    process.env.YGOTOOLS_MDPRO3_ROOT &&
      resolve(
        root,
        process.env.YGOTOOLS_MDPRO3_ROOT,
        "Data/locales/en-US/cards.cdb",
      ),
    resolve(root, "extern/MDPro3/Data/locales/en-US/cards.cdb"),
    resolve(root, database),
  ].filter(Boolean);
  if (!required && !input) return;
  if (
    !required &&
    existsSync(join(destination, "index.sha256")) &&
    existsSync(join(destination, "reference.json")) &&
    hash(readFileSync(join(destination, "reference.json"))) ===
      pinnedReferenceHash &&
    existsSync(join(resolve(input), "index.sha256")) &&
    readFileSync(join(destination, "index.sha256"), "utf8") ===
      readFileSync(join(resolve(input), "index.sha256"), "utf8")
  )
    return;
  const content = readJson(dataFile);
  let coverage;
  if (input) {
    coverage = importCalculatorPackage(resolve(input), destination, content);
  } else {
    const referencePath = resolve(
      root,
      "extern/ygo-advanced-probability-calculator-web/YGOProbabilityCalculatorBlazor/wwwroot/data/card-catalog.v1.json",
    );
    const referenceData = readFileSync(referencePath);
    if (hash(referenceData) !== pinnedReferenceHash) {
      throw new Error(
        "Local card metadata does not match the pinned reference catalogue. Restore the documented calculator submodule revision.",
      );
    }
    const reference = JSON.parse(referenceData);
    const rows = new Map();
    for (const dbPath of new Set(dbPaths)) {
      for (const row of readCardDatabase(dbPath)) {
        if (!rows.has(row.id)) rows.set(row.id, row);
      }
    }
    if (!rows.size)
      throw new Error(
        "Provide the local MDPro3 SQLite catalogue via MDPRO_CARD_DB, or import CALCULATOR_ASSETS_DIR.",
      );
    const cards = buildCardIndex(reference, content, [...rows.values()], {});
    const guideIds = new Set(
      content.decks
        .flatMap((deck) => sections.flatMap((section) => deck[section]))
        .flatMap((id) => [id, cards[id]?.canonicalId]),
    );
    const orderedIds = new Set([
      ...guideIds,
      ...Object.keys(cards).map(Number),
    ]);
    const cache = resolve(root, ".cache/calculator-assets");
    mkdirSync(cache, { recursive: true });
    const stage = mkdtempSync(join(cache, "package-"));
    try {
      const stablePackage = join(cache, "package-v1");
      const manifest = join(stage, "rendered.json");
      const job = join(stage, "job.json");
      mkdirSync(join(stage, "package", "faces"), { recursive: true });
      writeJson(job, {
        guideIds: [...guideIds],
        cards: [...orderedIds]
          .filter(positiveId)
          .map((id) => rows.get(id) ?? { id }),
        faceRoots: [
          process.env.CALCULATOR_SCANS_DIR,
          resolve(root, "web/public/local-study/scans"),
          resolve(root, "web/public/local-study/faces"),
        ]
          .filter(Boolean)
          .map((path) => resolve(path)),
        artRoots: [
          process.env.CALCULATOR_ILLUSTRATIONS_DIR,
          resolve(root, "web/public/local-study/illustrations"),
          resolve(root, "web/public/generated/art"),
        ]
          .filter(Boolean)
          .map((path) => resolve(path)),
        cache: join(cache, "render-cache"),
        output: join(stage, "package", "faces"),
        manifest,
        template: resolve(template),
        fonts: resolve(fonts),
        bundles: resolve(root, bundles),
      });
      const rendered = spawnSync(
        "uv",
        [
          "run",
          "--frozen",
          "python",
          "scripts/prepare_study_faces.py",
          "--calculator-job",
          job,
        ],
        { cwd: root, stdio: "inherit" },
      );
      if (rendered.error || rendered.status !== 0)
        throw new Error(
          `Card-face rendering failed: ${rendered.error?.message ?? rendered.status}`,
        );
      const { faces, failures } = readJson(manifest);
      writeJson(join(cache, "render-report.json"), failures);
      const packagePath = join(stage, "package");
      writeCalculatorPackage(
        packagePath,
        referenceData,
        content,
        buildCardIndex(reference, content, [...rows.values()], faces),
      );
      coverage = importCalculatorPackage(packagePath, destination, content);
      importCalculatorPackage(packagePath, stablePackage, content);
      console.log(`Portable calculator asset package: ${stablePackage}`);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
  console.log(
    `Calculator faces cover ${coverage.coveredCount}/${coverage.requiredCount} passcodes across ${coverage.deckCount} guide lists.`,
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    prepareCalculatorAssets();
  } catch (error) {
    console.error(`Calculator assets: ${error.message}`);
    process.exitCode = 1;
  }
}
