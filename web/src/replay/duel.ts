export type PublicCard = {
  id: number;
  name: string;
  text: string;
  position: number;
};
export type Source = "ready" | "missing" | "unreadable" | "busy" | "incompatible";
export type Lesson = {
  id: string;
  title: string;
  objective: string;
  scope: string;
  sources: string[];
  hand: PublicCard[];
  training: string;
  guideId: string | null;
  comboId: string | null;
  availability?: "ready" | "source_unavailable" | "incompatible";
  context?: { format: string; date: string; banlist: string } | null;
};
export type Lessons = { version: 1; source?: Source; provider?: "Omega" | "Ignis"; lessons: Lesson[] };
export type Start = { lessonId: string; mode: "watch" | "practice" };
export type Command = { sessionId: string; revision: number } & (
  | { action: "confirm"; promptId: string; picks: string[] }
  | { action: "seek"; step: number }
  | { action: "continue" | "restart" | "next" | "close" }
);
export type Prompt = {
  id: string;
  kind: string;
  label: string;
  options: { token: string; label: string; card: PublicCard | null }[];
  constraints: { min: number; max: number; ordered: boolean };
};
export type View = {
  sessionId: string;
  revision: number;
  lessonId: string;
  mode: "watch" | "practice";
  state:
    | "watch"
    | "guided"
    | "deviation"
    | "free"
    | "complete"
    | "ended"
    | "incompatible";
  step: number;
  total: number;
  board: {
    zones: {
      side: number;
      location: number;
      slot: number | null;
      count: number;
      cards: PublicCard[];
    }[];
  };
  chain: string[];
  history: string[];
  prompt: Prompt | null;
  message: string;
};

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const string = (v: unknown): v is string => typeof v === "string";
const integer = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(string);
const card = (v: unknown): v is PublicCard =>
  object(v) &&
  integer(v.id) &&
  string(v.name) &&
  string(v.text) &&
  integer(v.position);
const lesson = (v: unknown): v is Lesson =>
  object(v) &&
  string(v.id) &&
  v.id.length > 0 &&
  string(v.title) &&
  string(v.objective) &&
  string(v.scope) &&
  strings(v.sources) &&
  Array.isArray(v.hand) &&
  v.hand.every(card) &&
  string(v.training) &&
  (v.guideId === null || string(v.guideId)) &&
  (v.comboId === null || string(v.comboId)) &&
  (v.availability === undefined || ["ready", "source_unavailable", "incompatible"].includes(String(v.availability))) &&
  (v.context === undefined || v.context === null || (object(v.context) && string(v.context.format) && string(v.context.date) && string(v.context.banlist)));
const prompt = (v: unknown): v is Prompt =>
  object(v) &&
  string(v.id) &&
  v.id.length > 0 &&
  string(v.kind) &&
  string(v.label) &&
  Array.isArray(v.options) &&
  v.options.every(
    (o) =>
      object(o) &&
      string(o.token) &&
      o.token.length > 0 &&
      string(o.label) &&
      (o.card === null || card(o.card)),
  ) &&
  object(v.constraints) &&
  integer(v.constraints.min) &&
  integer(v.constraints.max) &&
  v.constraints.min <= v.constraints.max &&
  typeof v.constraints.ordered === "boolean";
const view = (v: unknown): v is View =>
  object(v) &&
  string(v.sessionId) &&
  v.sessionId.length > 0 &&
  integer(v.revision) &&
  string(v.lessonId) &&
  (v.mode === "watch" || v.mode === "practice") &&
  [
    "watch",
    "guided",
    "deviation",
    "free",
    "complete",
    "ended",
    "incompatible",
  ].includes(String(v.state)) &&
  integer(v.step) &&
  integer(v.total) &&
  v.step <= v.total &&
  object(v.board) &&
  Array.isArray(v.board.zones) &&
  v.board.zones.every(
    (z) =>
      object(z) &&
      integer(z.side) &&
      integer(z.location) &&
      (z.slot === null || integer(z.slot)) &&
      integer(z.count) &&
      Array.isArray(z.cards) &&
      z.cards.every(card) &&
      z.cards.length <= z.count,
  ) &&
  strings(v.chain) &&
  strings(v.history) &&
  (v.prompt === null || prompt(v.prompt)) &&
  string(v.message);

export class DuelHttpError extends Error {
  constructor(public readonly status: number, public readonly code?: string) {
    super(`Companion request failed (${status}).`);
  }
}

export async function request<T>(
  path: "lessons" | "sessions" | "command",
  signal: AbortSignal,
  body?: Start | Command,
): Promise<T | null> {
  const response = await fetch(`/api/duel/${path}`, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal,
    keepalive: !!body && "action" in body && body.action === "close",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    let code: string | undefined;
    if (/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get("content-type") ?? "")) {
      const data: unknown = await response.json().catch(() => null);
      if (object(data) && string(data.error)) code = data.error;
    }
    throw new DuelHttpError(response.status, code);
  }
  if (response.status === 204) {
    return null;
  }
  if (
    !/^application\/json(?:\s*;|\s*$)/i.test(
      response.headers.get("content-type") ?? "",
    )
  )
    throw new Error("Companion returned non-JSON content.");
  const data: unknown = await response.json();
  if (
    path === "lessons"
      ? !(
          object(data) &&
          data.version === 1 &&
          (data.provider === undefined || data.provider === "Omega" || data.provider === "Ignis") &&
          Array.isArray(data.lessons) &&
          data.lessons.every(lesson) &&
          (data.source === undefined ? data.lessons.every((item) => item.availability === undefined && item.context === undefined) :
            ["ready", "missing", "unreadable", "busy", "incompatible"].includes(String(data.source)) &&
            data.lessons.every((item) => item.availability !== undefined && item.context !== undefined &&
              (data.source === "ready" ? item.availability !== "source_unavailable" : item.availability === "source_unavailable") &&
              (item.availability === "ready" || item.hand.length === 0)))
        )
      : !view(data)
  )
    throw new Error("Invalid companion response.");
  return data as T;
}
