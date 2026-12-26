import type { LessonDocument, Node } from "../generated/lesson";

export const newId = (prefix: string): string =>
  `${prefix}-${crypto.randomUUID()}`;
export function newLesson(): LessonDocument {
  const node = newId("step"),
    variant = newId("variant");
  return {
    format: "ygolesson",
    version: 1,
    id: newId("lesson"),
    revision: 1,
    title: "Untitled lesson",
    objective: "",
    provenance: "",
    status: "draft",
    setup: {
      player: { lp: 8000, main: [], extra: [], opening: [] },
      opponent: { lp: 8000, main: [], extra: [], opening: [] },
      first: "player",
      seed: 0,
      seed_convention: "ocgcore-u32-v1",
      draw_direction: "first",
      draw_count: 5,
      rules: "TCG",
    },
    graph: {
      revision: 1,
      nodes: [
        {
          id: node,
          actor: "player",
          action: "other",
          unresolved: "Describe this step",
        },
      ],
      edges: [],
      variants: [
        { id: variant, name: "Main line", root: node, watch_default: true },
      ],
      starts: [{ id: newId("start"), name: "Beginning", node, variant }],
      goals: [],
    },
  };
}
export function changed(
  doc: LessonDocument,
  edit: (draft: LessonDocument) => void,
  onHintsOmitted?: () => void,
): LessonDocument {
  const next = structuredClone(doc);
  const paths = next.recording?.paths ?? [];
  edit(next);
  const nodes = new Set(next.graph.nodes.map((n) => n.id));
  next.hints = (next.hints ?? []).filter(
    (h) => nodes.has(h.node) && h.prefix.every((id) => nodes.has(id)),
  );
  next.recording = null;
  next.status = "draft";
  next.revision++;
  next.graph.revision++;
  const encoder = new TextEncoder();
  let size = encoder.encode(JSON.stringify(next)).length;
  let omitted = false;
  for (const path of paths) {
    for (const [i, decision] of path.decisions.entries()) {
      const prefix = path.decisions
        .slice(Math.max(0, i - 512), i)
        .map((d) => d.node);
      if (!nodes.has(decision.node) || !prefix.every((id) => nodes.has(id)))
        continue;
      if (next.hints.length >= 512) {
        omitted = true;
        continue;
      }
      const hint = {
        node: decision.node,
        prefix,
        answers: [...decision.choices, ...decision.outcomes]
          .slice(0, 64)
          .map((value) =>
            Array.from(JSON.stringify(value)).slice(0, 2000).join(""),
          ),
      };
      const extra =
        encoder.encode(JSON.stringify(hint)).length +
        (next.hints.length ? 1 : 0);
      if (size + extra > 1048576) {
        omitted = true;
        continue;
      }
      next.hints.push(hint);
      size += extra;
    }
  }
  if (omitted) onHintsOmitted?.();
  return next;
}
export function addBranch(
  doc: LessonDocument,
  source: string,
  variantId?: string,
): string {
  const id = newId("step");
  const parent = doc.graph.nodes.find((n) => n.id === source)!;
  const node: Node = {
    id,
    actor: parent.actor,
    action: "other",
    unresolved: "Select in MDPro3",
  };
  doc.graph.nodes.push(node);
  const existing = doc.graph.edges.filter((e) => e.source === source);
  const original =
    doc.graph.variants.find(
      (v) =>
        v.id === variantId &&
        (v.root === source ||
          doc.graph.edges.some(
            (e) => e.target === source && e.variants.includes(v.id),
          )),
    ) ??
    doc.graph.variants.find(
      (v) =>
        v.root === source ||
        doc.graph.edges.some(
          (e) => e.target === source && e.variants.includes(v.id),
        ),
    ) ??
    doc.graph.variants[0];
  let variant = original.id;
  if (existing.length) {
    variant = newId("variant");
    doc.graph.variants.push({
      id: variant,
      name: `Branch ${doc.graph.variants.length + 1}`,
      root: original.root,
      ...(original.setup ? { setup: structuredClone(original.setup) } : {}),
      watch_default: false,
    });
    // Copy only the prefix leading to this decision, keeping the old continuation intact.
    let current = source;
    while (current !== original.root) {
      const previous = doc.graph.edges.find(
        (e) => e.target === current && e.variants.includes(original.id),
      );
      if (!previous) break;
      previous.variants.push(variant);
      current = previous.source;
    }
    doc.graph.starts.push({
      id: newId("start"),
      name: "Beginning",
      node: original.root,
      variant,
    });
  }
  doc.graph.edges.push({
    id: newId("edge"),
    source,
    target: id,
    variants: [variant],
    kind: "continuation",
    order: existing.length,
    label: "",
  });
  return id;
}

export function splitEdge(doc: LessonDocument, edgeId: string): string {
  const edge = doc.graph.edges.find((e) => e.id === edgeId)!;
  const id = newId("step");
  doc.graph.nodes.push({
    id,
    actor: doc.graph.nodes.find((n) => n.id === edge.source)!.actor,
    action: "other",
    unresolved: "Select in MDPro3",
  });
  const target = edge.target;
  edge.target = id;
  doc.graph.edges.push({
    id: newId("edge"),
    source: id,
    target,
    variants: [...edge.variants] as [string, ...string[]],
    kind: "continuation",
    order: 0,
  });
  return id;
}
export function removeLeaf(doc: LessonDocument, id: string): void {
  const incoming = doc.graph.edges.filter((e) => e.target === id);
  const outgoing = doc.graph.edges.filter((e) => e.source === id);
  if (
    incoming.length === 1 &&
    outgoing.length === 1 &&
    !doc.graph.variants.some((v) => v.root === id)
  ) {
    if (
      doc.graph.starts.some((s) => s.node === id) ||
      doc.graph.goals.some((g) => g.node === id) ||
      doc.graph.nodes.some((n) => n.timing?.after === id)
    )
      throw Error(
        "Remove the step's starts, goals and timing references first.",
      );
    if (
      JSON.stringify([...incoming[0].variants].sort()) !==
      JSON.stringify([...outgoing[0].variants].sort())
    )
      throw Error("Cannot remove across variant boundaries.");
    incoming[0].target = outgoing[0].target;
    doc.graph.edges = doc.graph.edges.filter((e) => e.id !== outgoing[0].id);
    doc.graph.nodes = doc.graph.nodes.filter(
      (n) => n.id !== id,
    ) as typeof doc.graph.nodes;
    return;
  }
  if (doc.graph.nodes.some((n) => n.timing?.after === id))
    throw Error("Remove timing references to this step first.");
  if (
    doc.graph.nodes.length === 1 ||
    doc.graph.edges.some((e) => e.source === id) ||
    doc.graph.variants.some((v) => v.root === id)
  )
    throw Error("Only leaf steps can be removed.");
  const removed = doc.graph.edges.filter((e) => e.target === id);
  doc.graph.edges = doc.graph.edges.filter((e) => e.target !== id);
  doc.graph.nodes = doc.graph.nodes.filter(
    (n) => n.id !== id,
  ) as typeof doc.graph.nodes;
  doc.graph.goals = doc.graph.goals.filter((g) => g.node !== id);
  doc.graph.starts = doc.graph.starts.filter(
    (s) => s.node !== id,
  ) as typeof doc.graph.starts;
  for (const edge of removed)
    for (const variant of edge.variants) {
      if (
        !doc.graph.edges.some((e) => e.variants.includes(variant)) &&
        doc.graph.variants[0].id !== variant
      ) {
        doc.graph.variants = doc.graph.variants.filter(
          (v) => v.id !== variant,
        ) as typeof doc.graph.variants;
        doc.graph.starts = doc.graph.starts.filter(
          (s) => s.variant !== variant,
        ) as typeof doc.graph.starts;
      }
    }
}

export function duplicateLine(
  doc: LessonDocument,
  source: string,
  variantId?: string,
): string {
  const selected =
    doc.graph.variants.find(
      (v) =>
        v.id === variantId &&
        (v.root === source ||
          doc.graph.edges.some(
            (e) => e.target === source && e.variants.includes(v.id),
          )),
    ) ??
    doc.graph.variants.find(
      (v) =>
        v.root === source ||
        doc.graph.edges.some(
          (e) => e.target === source && e.variants.includes(v.id),
        ),
    )!;
  const child = addBranch(doc, source, selected.id);
  const originalEdge = doc.graph.edges.find(
    (e) =>
      e.source === source &&
      e.target !== child &&
      e.variants.includes(selected.id),
  );
  if (!originalEdge) return child;
  const variant = doc.graph.edges.find((e) => e.target === child)!.variants[0];
  let original = originalEdge.target,
    copy = child;
  const mapping = new Map<string, string>();
  while (true) {
    mapping.set(original, copy);
    Object.assign(
      doc.graph.nodes.find((n) => n.id === copy)!,
      structuredClone(doc.graph.nodes.find((n) => n.id === original)!),
      { id: copy },
    );
    const next = doc.graph.edges.find(
      (e) => e.source === original && e.variants.includes(selected.id),
    );
    if (!next) break;
    const id = newId("step");
    doc.graph.nodes.push({ id, actor: "player", action: "other" });
    doc.graph.edges.push({
      ...structuredClone(next),
      id: newId("edge"),
      source: copy,
      target: id,
      variants: [variant],
    });
    original = next.target;
    copy = id;
  }
  for (const [oldId, mappedId] of mapping) {
    const node = doc.graph.nodes.find((n) => n.id === mappedId)!;
    if (node.timing?.after && mapping.has(node.timing.after))
      node.timing.after = mapping.get(node.timing.after)!;
    const goals = doc.graph.goals.filter((g) => g.node === oldId);
    for (const goal of goals)
      doc.graph.goals.push({
        ...structuredClone(goal),
        id: newId("goal"),
        node: mappedId,
      });
  }
  return child;
}
export function moveEdge(
  doc: LessonDocument,
  edgeId: string,
  direction: -1 | 1,
): void {
  const edge = doc.graph.edges.find((e) => e.id === edgeId)!;
  const siblings = doc.graph.edges
    .filter((e) => e.source === edge.source)
    .sort((a, b) => a.order - b.order);
  const index = siblings.indexOf(edge),
    other = siblings[index + direction];
  if (other) {
    const old = edge.order;
    edge.order = other.order;
    other.order = old;
  }
}

export function moveStepLater(doc: LessonDocument, id: string): void {
  const incoming = doc.graph.edges.filter((e) => e.target === id),
    outgoing = doc.graph.edges.filter((e) => e.source === id);
  if (incoming.length !== 1 || outgoing.length !== 1)
    throw Error("Reordering requires a single incoming and outgoing edge.");
  const next = outgoing[0].target,
    following = doc.graph.edges.filter((e) => e.source === next);
  if (
    doc.graph.edges.filter((e) => e.target === next).length !== 1 ||
    following.length > 1 ||
    doc.graph.variants.some((v) => v.root === next)
  )
    throw Error("Cannot reorder across a branch.");
  if (
    JSON.stringify(incoming[0].variants.slice().sort()) !==
      JSON.stringify(outgoing[0].variants.slice().sort()) ||
    (following[0] &&
      JSON.stringify(following[0].variants.slice().sort()) !==
        JSON.stringify(outgoing[0].variants.slice().sort()))
  )
    throw Error("Cannot reorder across variant boundaries.");
  incoming[0].target = next;
  outgoing[0].source = next;
  outgoing[0].target = id;
  if (following[0]) following[0].source = id;
}
