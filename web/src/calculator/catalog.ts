import type { CardInfo } from "./protocol";

export interface CatalogCard {
  passcode: number;
  canonicalId: number;
  name: string;
  type: string | null;
  attribute: string | null;
  race: string | null;
  level: number | null;
  atk?: number | null;
  def?: number | null;
  naturalSection: "main" | "extra" | null;
  referenceKey: number | null;
  faceUrl: string | null;
  faceStatus: "ready" | "missing";
  text: string | null;
}

export interface CalculatorCatalog {
  version: 1;
  cards: Record<number, CatalogCard>;
  checksums: Record<string, string>;
}

export interface CalculatorReference {
  version: number;
  cards: CardInfo[];
}

export async function loadCalculatorCatalog(
  signal?: AbortSignal,
): Promise<CalculatorCatalog> {
  const catalog = await loadAsset<CalculatorCatalog>("index.json", signal);
  if (catalog.version !== 1 || !catalog.cards || !catalog.checksums) {
    throw new Error("The calculator catalogue uses an unsupported version.");
  }
  return catalog;
}

export async function loadCalculatorReference(
  signal?: AbortSignal,
): Promise<CalculatorReference> {
  const reference = await loadAsset<CalculatorReference>(
    "reference.json",
    signal,
  );
  if (!Array.isArray(reference.cards))
    throw new Error("Calculator reference metadata is invalid.");
  return reference;
}

async function loadAsset<T>(file: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/calculator-assets/${file}`, { signal });
  if (!response.ok || !response.headers.get("content-type")?.includes("json")) {
    throw new Error(
      "Calculator card data is unavailable. Prepare the calculator asset package and retry.",
    );
  }
  return response.json() as Promise<T>;
}
