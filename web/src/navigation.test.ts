import { expect, it } from "vitest";
import { guideHref, parseRoute } from "./navigation";

it("preserves bookmarks", () => {
  expect(parseRoute("#combos")).toEqual({
    kind: "guide",
    id: "trif-medius",
    section: "combos",
  });
  expect(guideHref("toon", "combos", "tri-brigade")).toBe(
    "#guide/toon/combos/tri-brigade",
  );
  expect(parseRoute("#guide/toon/%63ombos/tri-brigade")).toEqual({
    kind: "guide",
    id: "toon",
    section: "combos",
    variantId: "tri-brigade",
  });
});

it("rejects extra path segments on legacy source bookmarks", () => {
  expect(parseRoute("#source-banlist/details")).toEqual({ kind: "missing" });
});

import { metaHref } from "./navigation";
it("links current and permanent matchups", () => {
  expect(metaHref("current", "unchained")).toBe("#meta/current/unchained");
  expect(
    parseRoute(metaHref("2026-01-01--2026-01-02--r1", "unchained")),
  ).toEqual({
    kind: "meta",
    editionId: "2026-01-01--2026-01-02--r1",
    matchupId: "unchained",
  });
  expect(parseRoute("#meta/%2F")).toEqual({ kind: "missing" });
});

it("recognizes the duel lessons tool", () => {
  expect(parseRoute("#lessons")).toEqual({ kind: "lessons" });
});
