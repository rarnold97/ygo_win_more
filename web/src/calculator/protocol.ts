// Site worker messages. Reference session JSON stays PascalCase and is decoded by SessionService.
export type Request = {
  revision: number;
  action: "opening" | "advanced" | "upgrade" | "prepare" | "import" | "export";
  payload: unknown;
};
export type Reply = {
  revision: number;
  status: "ready" | "preliminary" | "complete" | "error";
  payload: unknown;
};

export type OpeningCard = { id: string; copies: number };
export type OpeningGoal = {
  id: string;
  cardId: string;
  min: number;
  max: number;
};
export type OpeningPayload = {
  cards: OpeningCard[];
  handSize: number;
  goals: OpeningGoal[];
};
export type StorageTier = "Standard" | "High" | "VeryHigh";
export type AdvancedPayload = {
  session: object;
  comboIds: string[]; // One stable ID for every combo, including disabled rows.
  storageTier?: StorageTier;
  workUnits?: number;
};
export type CardInfo = {
  id: number;
  name: string;
  type?: string;
  frameType?: string;
  race?: string;
  attribute?: string;
  level?: number;
  linkVal?: number;
  scale?: number;
  archetype?: string;
  resolvedArchetypes?: string[];
  resolvedNames?: string[];
  mentionedNames?: string[];
  canonicalCardId?: number;
  artworkImageIds?: number[];
  artworkMetadataKnown?: boolean;
};
export type PreparePayload = { cards: (OpeningCard & { info: CardInfo })[] };
export type ImportPayload = { json: string };
export type ExportPayload = { session: object };
export type EffectNote = {
  id: string;
  summary: string;
  limitations: string;
  canExecute: boolean;
  canRestore: boolean;
};
export type SessionReply<T = object> = {
  session: T;
  notes: EffectNote[];
  properties?: import("./workspace").ReferenceCategory[];
  json: string;
};
export type Fraction = { numerator: string; denominator: string };
export type OddsRow = Fraction & {
  id: string;
  kind: "opening" | "combo" | "group" | "total";
  accuracy: "Exact" | "Bounded" | "Uncertified";
  evidence: string;
  lower?: Fraction;
  upper?: Fraction;
};
export type CalculationFailure =
  | "WorkLimit"
  | "StorageLimit"
  | "Unsupported"
  | "Cancelled"
  | "InvalidInput"
  | "Error";
export type AutomaticExactOutcome =
  | "Completed"
  | "Deadline"
  | "WorkLimit"
  | "StorageLimit"
  | "Unsupported"
  | "Error"
  | "NoTime";
type Stages = {
  automaticExact?: AutomaticExactOutcome;
  fastFailure?: CalculationFailure;
};
// A terminal message can retain valid Fast rows after an unsuccessful upgrade.
export type OddsReply = Stages & {
  rows: OddsRow[];
  completion: "Success" | CalculationFailure;
  warning?: string;
};
export type ErrorReply = Stages & {
  message: string;
  completion: CalculationFailure;
};
