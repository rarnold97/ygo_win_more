import type {
  BoardState,
  Change,
  ReplayAction,
  ReplayDefinition,
} from "../generated/replay";
import { applyAction, matches, bindAction } from "./engine";
export interface Progress {
  board: BoardState;
  anchor: { board: BoardState; node: string; historyLength: number };
  candidates: string[];
  status: string;
  completed: { id: string; moves?: Change[] }[];
}
export interface PracticeSession extends Progress {
  replay: ReplayDefinition;
  history: Progress[];
}
export type PracticeCommand =
  | { kind: "action"; action: ReplayAction }
  | { kind: "choose"; node: string }
  | { kind: "undo" | "return" };
export function startPractice(
  replay: ReplayDefinition,
  opening: BoardState,
): PracticeSession {
  return {
    replay,
    board: structuredClone(opening),
    anchor: {
      board: structuredClone(opening),
      node: "start",
      historyLength: 0,
    },
    history: [],
    candidates: [],
    status: "Opening position",
    completed: [],
  };
}
export function recommended(session: PracticeSession): ReplayAction[] {
  return session.replay.edges
    .filter(
      (e) =>
        e.source === session.anchor.node &&
        (e.requires ?? []).every((f) => session.board.facts?.includes(f)),
    )
    .flatMap((e) => {
      const authoredChain: string[] = [];
      return e.actions.flatMap((authored) => {
        if (authored.kind === "activate" && authored.effect)
          authoredChain.push(authored.effect.id);
        const resolves =
          authored.kind === "resolve" ? authoredChain.pop() : undefined;
        if (session.completed.some(({ id }) => id === authored.id)) return [];
        if (resolves && session.board.chain?.at(-1)?.id !== resolves) return [];
        const action = bindAction(session.replay, session.board, authored);
        try {
          applyAction(session.board, action);
          return [action];
        } catch {
          return [];
        }
      });
    });
}
export function advancePractice(
  input: PracticeSession,
  command: PracticeCommand,
): PracticeSession {
  const s = structuredClone(input);
  const { replay: _, history: __, ...before } = structuredClone(s);
  if (command.kind === "undo") {
    const previous = s.history.pop();
    return previous ? { ...s, ...previous } : s;
  }
  if (command.kind === "return") {
    s.history.length = s.anchor.historyLength;
    s.board = structuredClone(s.anchor.board);
    s.candidates = [];
    s.completed = [];
    s.status = "Returned to " + s.anchor.node;
    return s;
  }
  s.history.push(before);
  if (command.kind === "choose") {
    if (!s.candidates.includes(command.node))
      throw Error("Checkpoint is not an eligible match");
    s.anchor = {
      board: structuredClone(s.board),
      node: command.node,
      historyLength: s.history.length,
    };
    s.candidates = [];
    s.completed = [];
    s.status = "Back on line at " + command.node;
    return s;
  }
  if (command.kind !== "action") return s;
  const expected = recommended(input).some((a) => a.id === command.action.id);
  s.board = applyAction(s.board, command.action);
  s.candidates = [];
  if (expected) {
    s.completed.push({
      id: command.action.id,
      moves: command.action.kind === "move" ? command.action.moves : undefined,
    });
  } else if (command.action.kind === "move") {
    // Reconcile location progress, not the turn facts recorded by real actions.
    s.completed = s.completed.filter(
      ({ moves }) =>
        !moves?.some((move) => {
          const atDestination = (board: BoardState) =>
            board.instances?.some(
              (i) =>
                i.id === move.instance &&
                i.zone === move.zone &&
                (i.host ?? null) === (move.host ?? null) &&
                (!move.position || i.position === move.position),
            );
          return atDestination(before.board) && !atDestination(s.board);
        }),
    );
  }
  if (s.board.chain?.length) {
    s.status = "Chain pending; finish resolving before matching";
    return s;
  }
  const eligible = new Set<string>();
  const visit = (node: string) => {
    for (const edge of s.replay.edges.filter((e) => e.source === node))
      if (
        (edge.requires ?? []).every((f) => s.board.facts?.includes(f)) &&
        !eligible.has(edge.target)
      ) {
        eligible.add(edge.target);
        visit(edge.target);
      }
  };
  visit(s.anchor.node);
  const candidates = s.replay.nodes
    .filter((n) => eligible.has(n.id) && matches(s.board, n.conditions))
    .map((n) => n.id);
  if (candidates.length === 1) {
    s.anchor = {
      board: structuredClone(s.board),
      node: candidates[0],
      historyLength: s.history.length,
    };
    s.completed = [];
    s.candidates = [];
    s.status = "Back on line at " + candidates[0];
  } else if (candidates.length > 1) {
    s.candidates = candidates;
    s.status = "Choose the matching checkpoint";
  } else if (
    matches(
      s.board,
      s.replay.nodes.find((n) => n.id === s.anchor.node)?.conditions ?? [
        { fact: "opening-only" },
      ],
    )
  ) {
    s.status = "At " + s.anchor.node;
  } else {
    s.candidates = [];
    s.status = expected
      ? "Continue this combo step"
      : "Tutorial checkpoint not matched";
  }
  if (!candidates.length && !recommended(s).length)
    s.status = "No documented continuation from this position";
  if (
    s.anchor.node !== "start" &&
    !s.replay.edges.some((e) => e.source === s.anchor.node)
  )
    s.status += " · End of documented segment";
  return s;
}
