import type {
  BoardState,
  Change,
  Condition,
  Instance,
  ReplayAction,
  ReplayDefinition,
} from "../generated/replay";

export const fieldZones = ["opponent", "player"]
  .flatMap((side) => [
    ...Array.from({ length: 5 }, (_, i) => `${side}:m${i + 1}`),
    ...Array.from({ length: 5 }, (_, i) => `${side}:s${i + 1}`),
    `${side}:field`,
  ])
  .concat(["emz:1", "emz:2"]);
export const pileZones = ["player", "opponent"].flatMap((side) =>
  ["hand", "deck", "extra", "gy", "banished"].map((z) => `${side}:${z}`),
);

export function isGraveyard(zone: string): boolean {
  return zone === "player:gy" || zone === "opponent:gy";
}

function isPrivatePile(zone: string): boolean {
  return (
    zone === "opponent:hand" ||
    zone.endsWith(":deck") ||
    zone.endsWith(":extra")
  );
}

export function cardVisibility(
  instance: Instance,
): "private" | "concealed" | "visible" {
  if (isPrivatePile(instance.zone)) return "private";
  if (instance.position === "set" || instance.known === false)
    return "concealed";
  return "visible";
}

export function hasResponseWindow(state: BoardState): boolean {
  return (
    state.window === "after-add" ||
    (state.window === "response" && !!state.chain?.length)
  );
}

export function eligibility(
  state: BoardState,
  kind: string,
): { kind: "blocked" | "supported" | "manual"; reason: string } {
  if (state.window === "resolving")
    return {
      kind: "blocked",
      reason: "A chain is resolving; no new responses.",
    };
  if (kind === "droll") {
    if (
      !hasResponseWindow(state) ||
      (state.window !== "after-add" && !state.after_add)
    )
      return {
        kind: "blocked",
        reason: "No card has been added from the Main Deck yet.",
      };
    if (state.facts?.includes("droll"))
      return { kind: "blocked", reason: "Droll already applies this turn." };
    return { kind: "supported", reason: "" };
  }
  if (kind === "ash") {
    if (state.window !== "response" || state.chain?.at(-1)?.kind !== "search")
      return {
        kind: "blocked",
        reason: "No supported Deck effect to respond to.",
      };
    if (state.facts?.includes("used:ash"))
      return {
        kind: "blocked",
        reason: "Ash has already been used this turn.",
      };
    return { kind: "supported", reason: "" };
  }
  if (!hasResponseWindow(state))
    return { kind: "blocked", reason: "No current response window." };
  return {
    kind: "manual",
    reason: "Unmodeled interaction; resolve manually, not engine-verified.",
  };
}

export function applyMoves(
  state: BoardState,
  moves: Change[],
  typed = false,
): void {
  for (const move of moves) {
    const instance = state.instances?.find((i) => i.id === move.instance);
    if (!instance) throw Error("Unknown instance");
    if (typed && instance.card_id == null)
      throw Error("An unspecified card cannot pay a typed cost");
    if (![...fieldZones, ...pileZones, "material"].includes(move.zone))
      throw Error("Unknown destination");
    if (move.zone === "material") {
      const host = state.instances?.find((i) => i.id === move.host);
      if (!host || host.id === instance.id || !fieldZones.includes(host.zone))
        throw Error("Invalid material host");
    }
    instance.zone = move.zone;
    instance.position = isGraveyard(move.zone)
      ? "faceup"
      : (move.position ?? "faceup");
    instance.host = move.host ?? null;
    if (
      instance.known === false &&
      instance.card_id != null &&
      instance.position !== "set" &&
      !isPrivatePile(instance.zone)
    )
      instance.known = true;
  }
  const slots = new Set<string>();
  for (const i of state.instances ?? []) {
    if (fieldZones.includes(i.zone)) {
      if (slots.has(i.zone)) throw Error("Destination occupied");
      slots.add(i.zone);
    }
    if (
      i.zone === "material" &&
      !state.instances?.some(
        (h) => h.id === i.host && fieldZones.includes(h.zone),
      )
    )
      throw Error("Move attached materials before their host leaves the field");
  }
}

export function applyAction(
  input: BoardState,
  action: ReplayAction,
): BoardState {
  const state: BoardState = structuredClone(input);
  state.instances ??= [];
  state.chain ??= [];
  state.facts ??= [];
  state.log ??= [];
  const actor = state.instances.find((i) => i.id === action.actor);
  if (
    action.kind === "activate" &&
    action.actor &&
    (!actor || actor.position === "set")
  )
    throw Error("The activating card must be present and face-up");
  const conditions = action.conditions ?? [];
  if (!matches(state, conditions))
    throw Error("Prerequisite card, material or restriction not satisfied");
  if (actor && action.kind === "activate") {
    for (const instance of [
      actor,
      ...(action.costs ?? []).map((move) =>
        state.instances!.find((i) => i.id === move.instance),
      ),
    ]) {
      if (!instance) throw Error("Missing activating card or material");
      const prerequisites = conditions.filter(
        (c) => c.zone && !c.absent && c.card_id === instance.card_id,
      );
      if (
        prerequisites.length &&
        !prerequisites.some((c) => matchesInstance(state, instance, c, actor))
      )
        throw Error("Prerequisite activating card or material not satisfied");
    }
    for (const c of conditions) {
      if (
        !c.absent &&
        c.host_card === actor.card_id &&
        c.host_card != null &&
        state.instances.filter((i) => matchesInstance(state, i, c, actor))
          .length < (c.count ?? 1)
      )
        throw Error("The activating card does not have the required material");
    }
  }
  if (action.requires?.some((f) => !state.facts!.includes(f)))
    throw Error("Required effect, resource or prerequisite missing");
  if (state.window === "resolving" && action.kind !== "resolve")
    throw Error("A chain is resolving");
  let history = action.label;
  if (action.kind === "activate") {
    if (!action.effect) throw Error("Missing effect");
    const kind = action.effect.kind;
    const manual = !!(
      action.manual ||
      action.effect.manual ||
      kind === "manual"
    );
    if (manual && !hasResponseWindow(state))
      throw Error("No current response window.");
    if (kind === "ash" || kind === "droll") {
      const check = eligibility(state, kind);
      if (check.kind === "blocked") throw Error(check.reason);
    } else if (state.chain.length && !manual)
      throw Error(
        "Use a response instead of advancing the tutorial during an open chain",
      );
    if (action.effect.kind === "search" && state.facts.includes("droll"))
      throw Error("Droll prevents adding from the Main Deck this turn");
    if (state.facts.includes(`used:${action.effect.id}`))
      throw Error("This authored effect has already been used");
    if (kind === "ash" && action.effect.target !== state.chain.at(-1)?.id)
      throw Error("Ash must target the most recent Deck effect");
    if (
      manual &&
      action.effect.target &&
      !state.chain.some((l) => l.id === action.effect?.target)
    )
      throw Error("Missing declared target");
    applyMoves(state, action.costs ?? [], action.typed_cost);
    if (manual) history = `Manual response declared: ${action.label}`;
    state.chain.push({
      ...structuredClone(action.effect),
      ...(manual ? { manual: true } : {}),
    });
    state.facts.push(`used:${action.effect.id}`);
    state.after_add = state.window === "after-add" || !!state.after_add;
    state.window = "response";
    state.added = false;
  } else if (action.kind === "resolve") {
    const link = state.chain.pop();
    if (!link) throw Error("No pending chain");
    const prevented = link.kind === "search" && state.facts.includes("droll");
    history = link.negated
      ? `Negated: ${link.label}`
      : prevented
        ? `Resolved without adding (Droll): ${link.label}`
        : link.manual
          ? `Manually resolved: ${link.label}`
          : `Resolved: ${link.label}`;
    if (!link.negated && !prevented) {
      if (link.kind === "ash") {
        const target = state.chain.find((l) => l.id === link.target);
        if (!target) throw Error("Missing Ash target");
        target.negated = true;
      } else if (link.kind === "droll") state.facts.push("droll");
      else {
        if (link.manual && link.target) {
          const target = state.chain.find((l) => l.id === link.target);
          if (!target) throw Error("Missing declared target");
          target.negated = true;
        }
        applyMoves(state, link.moves ?? []);
        state.facts.push(...(link.facts ?? []));
        if (link.kind === "search") state.added = true;
      }
    }
    if (!state.chain.length) state.after_add = !!state.added;
    state.window = state.chain.length
      ? "resolving"
      : state.added
        ? "after-add"
        : "none";
  } else if (action.kind === "pass") {
    if (state.chain.length) throw Error("Choose Resolve for the pending chain");
    state.window = "none";
    state.added = false;
    state.after_add = false;
  } else {
    if (state.chain.length)
      throw Error("Resolve the chain before moving cards");
    const extraDeckSummon =
      !action.manual &&
      action.moves?.some(
        (move) =>
          fieldZones.includes(move.zone) &&
          state.instances!.some(
            (i) => i.id === move.instance && i.zone.endsWith(":extra"),
          ),
      );
    if (
      extraDeckSummon &&
      action.moves?.some(
        (move) =>
          move.zone.endsWith(":gy") &&
          state.instances!.some(
            (i) =>
              i.id === move.instance &&
              i.position === "set" &&
              fieldZones.includes(i.zone),
          ),
      )
    )
      throw Error("The authored summon requires face-up materials");
    applyMoves(state, action.costs ?? [], action.typed_cost);
    applyMoves(state, action.moves ?? []);
    state.facts.push(...(action.facts ?? []));
    state.window = "none";
    state.added = false;
    state.after_add = false;
  }
  state.facts = [...new Set(state.facts)];
  state.log.push(history);
  return state;
}

function matchesInstance(
  state: BoardState,
  i: Instance,
  c: Condition,
  actor?: Instance,
): boolean {
  return (
    i.card_id === c.card_id &&
    (i.zone === c.zone ||
      (c.zone?.endsWith(":m") === true && i.zone.startsWith(c.zone)) ||
      (c.zone?.endsWith(":s") === true && i.zone.startsWith(c.zone))) &&
    (!c.position || i.position === c.position) &&
    (c.host_card == null ||
      !!state.instances?.some(
        (h) =>
          h.id === i.host &&
          h.card_id === c.host_card &&
          (!actor || actor.card_id !== c.host_card || h.id === actor.id),
      ))
  );
}

export function matches(state: BoardState, conditions: Condition[]): boolean {
  return conditions.every((c) => {
    const match = c.fact
      ? !!state.facts?.includes(c.fact)
      : (state.instances ?? []).filter((i) => matchesInstance(state, i, c))
          .length >= (c.count ?? 1);
    return c.absent ? !match : match;
  });
}

export function bindAction(
  replay: ReplayDefinition,
  board: BoardState,
  input: ReplayAction,
  preferredActor?: string,
): ReplayAction {
  const action = structuredClone(input);
  const bindings = new Map<string, string>();
  const used = new Set<string>();
  const moves = [
    ...(action.costs ?? []),
    ...(action.moves ?? []),
    ...(action.effect?.moves ?? []),
  ];
  for (const id of new Set([action.actor, ...moves.map((m) => m.instance)])) {
    if (!id) continue;
    const original = replay.opening.instances?.find((i) => i.id === id);
    if (original?.card_id == null) continue;
    const conditions = (action.conditions ?? []).filter(
      (c) => c.card_id === original.card_id && c.zone && !c.absent,
    );
    const actor =
      action.kind === "activate" && id !== action.actor
        ? board.instances?.find(
            (i) =>
              i.id === (preferredActor ?? bindings.get(action.actor ?? "")),
          )
        : undefined;
    const candidates = (board.instances ?? []).filter(
      (i) =>
        i.card_id === original.card_id &&
        !used.has(i.id) &&
        (id !== action.actor ||
          action.kind !== "activate" ||
          i.position !== "set") &&
        (conditions.length
          ? conditions.some((c) => matchesInstance(board, i, c, actor))
          : i.id === id),
    );
    const chosen =
      id === action.actor && preferredActor
        ? candidates.find((i) => i.id === preferredActor)
        : (candidates.find((i) => i.id === id) ?? candidates[0]);
    if (chosen) {
      bindings.set(id, chosen.id);
      used.add(chosen.id);
    }
  }
  if (action.actor)
    action.actor = preferredActor ?? bindings.get(action.actor) ?? action.actor;
  for (const move of moves) {
    move.instance = bindings.get(move.instance) ?? move.instance;
    if (move.host) move.host = bindings.get(move.host) ?? move.host;
  }
  return action;
}

export interface WatchFrame {
  board: BoardState;
  node: string;
  step: string;
  action: string;
  choices: string[];
}
export function watchRoute(
  replay: ReplayDefinition,
  branchIds: string[],
): WatchFrame[] {
  let board = structuredClone(replay.opening),
    node = "start";
  const frames: WatchFrame[] = [
    { board, node, step: node, action: "Opening position", choices: [] },
  ];
  const visited = new Set<string>();
  while (!visited.has(node)) {
    visited.add(node);
    const edges = replay.edges.filter(
      (e) =>
        e.source === node &&
        (e.requires ?? []).every((f) => board.facts?.includes(f)),
    );
    const edge =
      edges.length === 1
        ? edges[0]
        : edges.find((e) => branchIds.includes(e.id));
    if (!edge) {
      frames.at(-1)!.choices = edges.map((e) => e.id);
      break;
    }
    for (const [index, action] of edge.actions.entries()) {
      board = applyAction(board, bindAction(replay, board, action));
      frames.push({
        board,
        node: index === edge.actions.length - 1 ? edge.target : node,
        step: edge.target,
        action: action.label,
        choices: [],
      });
    }
    node = edge.target;
    if (!matches(board, replay.nodes.find((n) => n.id === node)!.conditions))
      throw Error(`Authored checkpoint ${node} not satisfied`);
  }
  return frames;
}
