export type Route =
  | { kind: "library" | "calculator" | "glossary" | "duelingbook" | "lessons" | "lesson-designer" | "lesson-library" | "missing" }
  | { kind: "meta"; editionId: string; matchupId?: string }
  | { kind: "guide"; id: string; section: string; variantId?: string };

export const guideNav = [
  ["overview", "Field notes"],
  ["post-banlist", "Post-banlist strategy"],
  ["engines", "The engines"],
  ["combos", "Combo lab"],
  ["interaction", "Through interaction"],
  ["endboard", "Your endboard"],
  ["second", "Going second"],
  ["decklists", "Decklists"],
  ["sources", "Sources"],
] as const;
const legacy = new Set<string>([
  ...guideNav.map(([id]) => id),
  "post-banlist-chess",
  "post-banlist-mirror",
  "follow-up",
  "variants",
]);

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  if (!path || path === "library") return { kind: "library" };
  if (path.startsWith("calculator/share/")) return { kind: "calculator" };
  if (path === "calculator" || path === "glossary" || path === "duelingbook" || path === "lessons" || path === "lesson-designer" || path === "lesson-library") return { kind: path };
  if (legacy.has(path) || /^source-[^/]+$/.test(path))
    return { kind: "guide", id: "trif-medius", section: path };
  try {
    const [kind, id, section, variantId, ...extra] = path
      .split("/")
      .map(decodeURIComponent);
    if (
      kind === "meta" &&
      (id === "current" || editionPattern.test(id ?? "")) &&
      variantId === undefined &&
      (section === undefined || /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(section))
    )
      return { kind, editionId: id, matchupId: section };
    if (kind === "guide" && id && section && variantId !== "" && !extra.length)
      return variantId
        ? { kind, id, section, variantId }
        : { kind, id, section };
  } catch {
    /* Malformed escapes are unknown routes. */
  }
  return { kind: "missing" };
}

export function guideHref(
  id: string,
  section: string,
  variantId?: string,
): string {
  return (
    "#guide/" +
    [id, section, ...(variantId ? [variantId] : [])]
      .map(encodeURIComponent)
      .join("/")
  );
}

export const editionPattern =
  /^\d{4}-\d{2}-\d{2}--\d{4}-\d{2}-\d{2}--r[1-9]\d*$/;
export function metaHref(editionId: string, matchupId?: string): string {
  return (
    "#meta/" +
    encodeURIComponent(editionId) +
    (matchupId ? "/" + encodeURIComponent(matchupId) : "")
  );
}
