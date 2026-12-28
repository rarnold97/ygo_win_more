import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CardInfo,
  EffectNote,
  ErrorReply,
  OddsReply,
  OddsRow,
  OpeningGoal,
  Reply,
  Request,
  SessionReply,
} from "./protocol";
import {
  openingCards,
  labelsFor,
  toReferenceSession,
  type Workspace,
  type ReferenceCategory,
  type ReferenceCard,
  type ReferenceSession,
} from "./workspace";

type Calculation = {
  workspace: Workspace;
  status:
    | "blocked"
    | "opening"
    | "preparing"
    | "advanced"
    | "preliminary"
    | "complete"
    | "error"
    | "cancelled";
  message: string;
  opening: OddsRow[];
  advanced: OddsRow[];
  notes: EffectNote[];
  builtIns: ReferenceCard[];
  properties?: ReferenceCategory[];
} & Partial<Omit<OddsReply, "rows">>;

export function useCalculation(
  workspace: Workspace,
  selectedId: number | string | null,
  reference?: ReadonlyMap<number, CardInfo>,
) {
  const worker = useRef<Worker | null>(null);
  const [attempt, setAttempt] = useState(0);
  const stop = useRef<() => void>(() => {});
  const job = useMemo(() => {
    const cards = openingCards(workspace);
    const size = cards.reduce((total, c) => total + c.copies, 0);
    const { handSize } = workspace.settings;
    const message = !size
      ? "Add active Main Deck cards to calculate opening odds."
      : handSize < 1 || handSize > size
        ? "Choose a hand size from 1 to " + size + " for this Main Deck."
        : "";
    const initial: Calculation = {
      workspace,
      status: message ? "blocked" : "opening",
      message,
      opening: [],
      advanced: [],
      notes: [],
      builtIns: [],
    };
    return { cards, handSize, reference, attempt, initial };
  }, [workspace, reference, attempt]);
  const [current, setCurrent] = useState({ job, value: job.initial });
  useEffect(
    () => () => {
      worker.current?.terminate();
      worker.current = null;
    },
    [],
  );
  useEffect(() => {
    const { cards, handSize, initial } = job;
    const { revision } = workspace;
    let value = initial;
    const pendingCounts = [
      ...new Set(
        labelsFor(workspace)
          .map((l) => l.count)
          .filter(Boolean),
      ),
    ];
    const dealt: OddsRow[] = [];
    let closed = false;
    let pending: Request["action"] | undefined;
    let timer: number | undefined;
    const update = (changes: Partial<Calculation>) => {
      value = { ...value, ...changes };
      setCurrent({ job, value });
    };
    const dispose = () => {
      closed = true;
      window.clearTimeout(timer);
      if (pending) {
        worker.current?.terminate();
        worker.current = null;
      }
    };
    stop.current = () => {
      dispose();
      update({
        status: "cancelled",
        message: "Calculation cancelled.",
        advanced: [],
      });
    };
    const fail = (error: ErrorReply) => {
      worker.current?.terminate();
      worker.current = null;
      closed = true;
      update({ ...error, status: "error", advanced: [] });
    };
    const send = (action: Request["action"], payload: unknown) => {
      if (closed) return;
      pending = action;
      try {
        const engine = (worker.current ??= new Worker("/calculator-worker.js", {
          type: "module",
        }));
        engine.onerror = (event) => {
          if (!closed)
            fail({
              message:
                event.message ||
                "Calculator worker failed to load. Check the local engine files.",
              completion: "Error",
            });
        };
        engine.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (closed || data.revision !== revision || pending !== action)
            return;
          pending = undefined;
          if (data.status === "error") {
            fail(data.payload as ErrorReply);
            return;
          }
          if (action === "opening") {
            dealt.push(...(data.payload as OddsReply).rows);
            const n = pendingCounts.shift();
            if (n) {
              const prefix = "tag:" + n + ":";
              const goals: OpeningGoal[] = [];
              for (let k = 0; k <= Math.min(n, handSize); k++) {
                goals.push({
                  id: prefix + "eq:" + k,
                  cardId: "in",
                  min: k,
                  max: k,
                });
                if (k > 0 && k <= 3)
                  goals.push({
                    id: prefix + "min:" + k,
                    cardId: "in",
                    min: k,
                    max: handSize,
                  });
              }
              send("opening", {
                handSize,
                cards: [
                  { id: "in", copies: n },
                  {
                    id: "out",
                    copies: cards.reduce((sum, c) => sum + c.copies, 0) - n,
                  },
                ],
                goals,
              });
              return;
            }
            update({
              opening: dealt,
              status: "preparing",
            });
            prepare();
          } else if (action === "prepare") {
            const { session, notes, properties } =
              data.payload as SessionReply<ReferenceSession> & {
                properties?: ReferenceCategory[];
              };
            const entries = { ...workspace.entries };
            for (const { Copies, ...card } of session.Cards) {
              const entry = entries[card.Id];
              if (entry.needsPreparation) {
                entries[card.Id] = {
                  ...entry,
                  needsPreparation: false,
                  card: {
                    ...card,
                    Active: entry.card.Active,
                    Categories: [
                      ...card.Categories,
                      ...entry.card.Categories.filter(
                        (c) => c.Source === "User",
                      ),
                    ],
                  },
                };
              }
            }
            update({
              workspace: { ...workspace, entries },
              notes,
              properties,
              builtIns: [...session.Cards],
            });
            advance();
          } else {
            const { rows, warning, ...diagnostics } = data.payload as OddsReply;
            const preliminary = data.status === "preliminary";
            update({
              ...diagnostics,
              advanced: rows,
              status: preliminary ? "preliminary" : "complete",
              message: warning ?? "",
            });
            if (preliminary) send("upgrade", {});
          }
        };
        engine.postMessage({ revision, action, payload } satisfies Request);
      } catch (error) {
        fail({ message: String(error), completion: "Error" });
      }
    };
    const advance = () => {
      if (initial.status === "blocked") return;
      if (!workspace.reference.Combos.some((c) => c.Active !== false)) {
        update({ status: "complete" });
        return;
      }
      update({ status: "advanced" });
      timer = window.setTimeout(
        () =>
          send("advanced", {
            session: toReferenceSession(value.workspace),
            comboIds: workspace.comboIds,
            storageTier: workspace.settings.storageTier,
            workUnits: workspace.settings.workUnits,
          }),
        200,
      );
    };
    const prepare = () => {
      const known = toReferenceSession(workspace).Cards.flatMap(
        ({ Id: id, Copies: copies }) => {
          const key = workspace.entries[id].referenceKey;
          const info = key !== null ? reference?.get(key) : undefined;
          return info ? [{ id, copies, info }] : [];
        },
      );
      if (reference) send("prepare", { cards: known });
      else advance();
    };
    if (initial.status === "blocked") prepare();
    else {
      const goals: OpeningGoal[] = cards.map(({ id }) => ({
        id,
        cardId: id,
        min: 1,
        max: handSize,
      }));
      // Effect-free distributions depend only on copy count for a fixed deck and hand.
      // Batch one representative per count so inspecting cards never interrupts an upgrade.
      const counts = new Set<number>();
      for (const { id: cardId, copies } of cards) {
        if (counts.has(copies)) continue;
        counts.add(copies);
        const prefix = "distribution:" + copies + ":";
        for (let i = 0; i <= Math.min(handSize, copies); i++) {
          goals.push(
            { id: prefix + "exact:" + i, cardId, min: i, max: i },
            { id: prefix + "atLeast:" + i, cardId, min: i, max: handSize },
            { id: prefix + "atMost:" + i, cardId, min: 0, max: i },
          );
        }
      }
      send("opening", { cards, handSize, goals });
    }
    return dispose;
  }, [job, workspace, reference]);
  // Effects run after paint. Never let even the first frame of a new draft expose old odds.
  const value = current.job === job ? current.value : job.initial;
  const selected = job.cards.find((c) => c.id === String(selectedId));
  const prefix = "distribution:" + selected?.copies + ":";
  const opening = value.opening.flatMap((row) => {
    if (!row.id.startsWith("distribution:")) return [row];
    return row.id.startsWith(prefix)
      ? [{ ...row, id: row.id.slice(prefix.length) }]
      : [];
  });
  return {
    ...value,
    opening,
    cancel: () => stop.current(),
    retry: () => setAttempt((n) => n + 1),
  };
}
