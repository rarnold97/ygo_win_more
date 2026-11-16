import type { Card, Deck } from "./generated/content";
const sections = ["main", "extra", "side"] as const;
export function parseDeck(input: string): Deck {
  if (new TextEncoder().encode(input).length > 1048576)
    throw Error("Deck input exceeds 1 MiB");
  const text = input.trim().replace(/^\uFEFF/, "");
  const deck: Deck = {
    id: "imported",
    title: "Imported deck",
    main: [],
    extra: [],
    side: [],
    format: "TCG Advanced",
    findings: [],
  };
  if (text.startsWith("ydke://")) {
    const parts = text.slice(7).split("!");
    if (parts.length !== 4 || parts[3] !== "")
      throw Error("YDKE requires three sections and trailing !");
    sections.forEach((section, i) => {
      if (
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
          parts[i],
        )
      )
        throw Error("Invalid Base64");
      const bytes = Uint8Array.from(atob(parts[i]), (c) => c.charCodeAt(0));
      if (bytes.length % 4)
        throw Error("Card payload must contain four bytes per ID");
      const view = new DataView(bytes.buffer);
      deck[section] = Array.from({ length: bytes.length / 4 }, (_, j) =>
        view.getUint32(j * 4, true),
      );
    });
  } else {
    let section: (typeof sections)[number] | null = null;
    text.split(/\r?\n/).forEach((raw, index) => {
      const line = raw.trim();
      const header = line.toLowerCase().replace(/\s+/g, "");
      if (["#main", "#extra", "#side", "!side"].includes(header))
        section = header.slice(1) as typeof section;
      else if (!line || line.startsWith("#")) return;
      else if (section && /^\d+$/.test(line) && Number(line) <= 4294967295)
        deck[section]!.push(Number(line));
      else throw Error(`Invalid card or section at line ${index + 1}`);
    });
  }
  return deck;
}
export function validateImportedDeck(deck: Deck, cards: Card[]): string[] {
  const warnings: string[] = [];
  const sizes = [
    ["Main", deck.main?.length ?? 0, 40, 60],
    ["Extra", deck.extra?.length ?? 0, 0, 15],
    ["Side", deck.side?.length ?? 0, 0, 15],
  ] as const;
  for (const [name, size, minimum, maximum] of sizes)
    if (size < minimum || size > maximum)
      warnings.push(`${name} Deck has ${size} cards; expected ${minimum}–${maximum}.`);
  const all = [...(deck.main ?? []), ...(deck.extra ?? []), ...(deck.side ?? [])];
  const counts = new Map<number, number>();
  for (const id of all) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const [id, count] of counts) {
    if (!cards.some((card) => card.id === id)) warnings.push(`Unknown card ID: ${id}.`);
    if (count > 3)
      warnings.push(`Card ${id} has ${count} copies across all sections; general limit is 3.`);
  }
  warnings.push(
    "Imported deck snapshot restrictions are not checked in the browser; verify the official TCG Advanced list.",
  );
  return warnings;
}

export function serializeDeck(deck: Deck, format: "ydk" | "ydke"): string {
  for (const section of sections)
    if (
      (deck[section] ?? []).some(
        (id) => !Number.isInteger(id) || id < 0 || id > 4294967295,
      )
    )
      throw Error("Invalid uint32 passcode");
  if (format === "ydk")
    return (
      "#created by yugioh-tools\n" +
      sections
        .map(
          (s) =>
            (s === "side" ? "!side" : "#" + s) +
            "\n" +
            (deck[s] ?? []).join("\n"),
        )
        .join("\n") +
      "\n"
    );
  return (
    "ydke://" +
    sections
      .map((s) => {
        const values = deck[s] ?? [];
        const bytes = new Uint8Array(values.length * 4);
        const view = new DataView(bytes.buffer);
        values.forEach((id, i) => view.setUint32(i * 4, id, true));
        return btoa(
          Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""),
        );
      })
      .join("!") +
    "!"
  );
}
