// Test-only graph and board; not shipped as guide content.
import type { BoardState, ReplayDefinition } from "../generated/replay";
export const opening: BoardState = {
  instances: [
    { id: "lucina", card_id: 1, zone: "player:m3" },
    { id: "peacock", card_id: 2, zone: "player:deck" },
    { id: "ash", card_id: 3, owner: "opponent", zone: "opponent:hand" },
    { id: "droll", card_id: 4, owner: "opponent", zone: "opponent:hand" },
  ],
  facts: [],
  chain: [],
  window: "none",
  added: false,
  log: [],
};
export const search = {
  id: "search",
  label: "Search",
  kind: "activate" as const,
  effect: {
    id: "search",
    label: "Lucina search",
    kind: "search" as const,
    moves: [{ instance: "peacock", zone: "player:hand" }],
    facts: ["search:resolved"],
  },
};
export const replay: ReplayDefinition = {
  id: "fixture",
  guide_id: "g",
  combo_id: "c",
  title: "Test only",
  coverage: "Test only",
  opening,
  nodes: [
    {
      id: "s1",
      conditions: [
        { fact: "search:resolved" },
        { card_id: 2, zone: "player:hand" },
      ],
    },
  ],
  edges: [
    {
      id: "start",
      source: "start",
      target: "s1",
      actions: [search, { id: "r", label: "Resolve", kind: "resolve" }],
    },
  ],
};
