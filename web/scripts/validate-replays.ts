import type { BoardState, ReplayBundle } from "../src/generated/replay";
import { applyAction, bindAction, matches } from "../src/replay/engine.ts";

export function validateAuthoredReplays(bundle: ReplayBundle): void {
  for (const replay of bundle.replays ?? []) {
    const name = `${replay.guide_id}/${replay.id}`;
    const executed = new Set<string>();
    const checkpoints = new Map(replay.nodes.map((node) => [node.id, node]));
    const pending: { node: string; board: BoardState; path: string[] }[] = [
      { node: "start", board: replay.opening, path: [] },
    ];

    while (pending.length) {
      const { node, board, path } = pending.pop()!;
      const route = path.join(" -> ") || "opening";
      if (
        board.chain?.length ||
        board.window === "resolving" ||
        board.window === "response"
      )
        throw Error(`${name} (${route}): pending chain at checkpoint ${node}`);
      if (node !== "start") {
        const checkpoint = checkpoints.get(node);
        if (!checkpoint || !matches(board, checkpoint.conditions))
          throw Error(`${name} (${route}): checkpoint ${node} not satisfied`);
      }
      const eligible = replay.edges.filter(
        (edge) =>
          edge.source === node &&
          (edge.requires ?? []).every((fact) => board.facts?.includes(fact)),
      );
      if (node === "start" && !eligible.length)
        throw Error(`${name}: no executable opening edge`);
      for (const edge of eligible) {
        if (path.includes(edge.id))
          throw Error(`${name} (${route}): cyclic edge ${edge.id}`);
        const nextPath = [...path, edge.id];
        let next = board;
        for (const action of edge.actions) {
          try {
            next = applyAction(next, bindAction(replay, next, action));
          } catch (error) {
            throw Error(
              `${name} (${nextPath.join(" -> ")}), action ${action.id}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
        executed.add(edge.id);
        // A merge can receive different board states. Check its continuation on each path.
        pending.push({ node: edge.target, board: next, path: nextPath });
      }
    }
    const unexecuted = replay.edges.filter((edge) => !executed.has(edge.id));
    if (unexecuted.length)
      throw Error(
        `${name}: no eligible incoming board for ${unexecuted.map((edge) => edge.id).join(", ")}`,
      );
  }
}
