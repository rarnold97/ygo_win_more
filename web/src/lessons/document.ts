import schemaJson from '../generated/lesson-schema.json' with { type: 'json' };
import type { LessonDocument } from '../generated/lesson';

// Validate the schema emitted by the Python build.
type Schema = { [key: string]: unknown };
const root = schemaJson as Schema;
// Unicode White_Space; U+FEFF is deliberately not whitespace.
const hasText = (value: string | null | undefined): boolean => !!value && /[^\p{White_Space}]/u.test(value);
function conforms(value: unknown, schema: Schema): boolean {
  if (schema.$ref) {
    const name = String(schema.$ref).split('/').pop()!;
    return conforms(value, (root.$defs as Record<string, Schema>)[name]);
  }
  if (Array.isArray(schema.anyOf)) return (schema.anyOf as Schema[]).some(s => conforms(value, s));
  if ('const' in schema && value !== schema.const) return false;
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false;
  switch (schema.type) {
    case 'null': return value === null;
    case 'boolean': return typeof value === 'boolean';
    case 'string': return typeof value === 'string' && (schema.minLength === undefined || [...value].length >= Number(schema.minLength)) && (schema.maxLength === undefined || [...value].length <= Number(schema.maxLength)) && (!schema.pattern || new RegExp(String(schema.pattern)).test(value));
    case 'integer':
    case 'number': return typeof value === 'number' && Number.isFinite(value) && (schema.type !== 'integer' || Number.isSafeInteger(value)) && (schema.minimum === undefined || value >= Number(schema.minimum)) && (schema.maximum === undefined || value <= Number(schema.maximum));
    case 'array': return Array.isArray(value) && (schema.minItems === undefined || value.length >= Number(schema.minItems)) && (schema.maxItems === undefined || value.length <= Number(schema.maxItems)) && value.every(v => conforms(v, schema.items as Schema));
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
      const obj = value as Record<string, unknown>, props = (schema.properties ?? {}) as Record<string, Schema>;
      if (schema.maxProperties !== undefined && Object.keys(obj).length > Number(schema.maxProperties)) return false;
      if (((schema.required ?? []) as string[]).some(k => !(k in obj))) return false;
      return Object.entries(obj).every(([k, v]) => Object.hasOwn(props, k) ? conforms(v, props[k]) : schema.additionalProperties === false ? false : typeof schema.additionalProperties === 'object' ? conforms(v, schema.additionalProperties as Schema) : true);
    }
    default: return schema.type === undefined;
  }
}
export function parseLesson(bytes: Uint8Array): LessonDocument {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) throw new Error('BOM not permitted');
  if (bytes.length > 1048576) throw new Error('lesson too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const frames: { object: boolean; expectKey: boolean; keys: Set<string>; key?: string; presentation?: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      const start = i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++;
        i++;
      }
      const token: string = JSON.parse(text.slice(start, i + 1));
      if (/(?:[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF])/.test(token)) throw new Error('invalid Unicode scalar');
      const frame = frames[frames.length - 1];
      if (frame?.object && frame.expectKey) {
        const key = token;
        if (frame.keys.has(key)) throw new Error('duplicate JSON property');
        frame.keys.add(key);
        frame.key = key;
        frame.expectKey = false;
      }
    } else if (char === '-' || (char >= '0' && char <= '9')) {
      const start = i;
      while (i + 1 < text.length && /[0-9eE+.-]/.test(text[i + 1])) i++;
      const token = text.slice(start, i + 1);
      const key = frames[frames.length - 1]?.key;
      if (!frames[frames.length - 1]?.presentation && key && ['version', 'revision', 'graph_revision', 'lp', 'passcode', 'seed', 'draw_count', 'turn', 'occurrence', 'chain', 'order', 'player_lp', 'opponent_lp'].includes(key) && /[.eE]/.test(token)) throw new Error('integer syntax required');
      if (!Number.isFinite(Number(token)) || Math.abs(Number(token)) > Number.MAX_SAFE_INTEGER) throw new Error('unsafe number');
    } else if (char === '{' || char === '[') {
      const parent = frames[frames.length - 1];
      frames.push({ object: char === '{', expectKey: char === '{', keys: new Set(), presentation: parent?.key === 'presentation' });
      if (frames.length > 32) throw new Error('lesson nesting too deep');
    } else if (char === '}' || char === ']') {
      if (!frames.length) throw new Error('invalid nesting');
      frames.pop();
    } else if (char === ',') {
      const frame = frames[frames.length - 1];
      if (frame?.object) frame.expectKey = true;
    }
  }
  const value: unknown = JSON.parse(text);
  if (!conforms(value, root)) throw new Error('invalid lesson schema');
  const doc = value as LessonDocument;
  const graph = doc.graph;
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const variants = new Map(graph.variants.map(v => [v.id, v]));
  for (const collection of [graph.nodes, graph.edges, graph.variants, graph.starts, graph.goals]) if (new Set(collection.map(x => x.id)).size !== collection.length) throw new Error('duplicate id');
  const setups = [doc.setup, ...graph.variants.flatMap(v => v.setup ? [v.setup] : [])];
  for (const setup of setups) {
    const entries = [setup.player, setup.opponent].flatMap(s => [...s.main, ...s.extra]);
    if (new Set(entries.map(c => c.id)).size !== entries.length) throw new Error('duplicate copy');
    for (const seat of [setup.player, setup.opponent]) if (new Set(seat.opening).size !== seat.opening.length || seat.opening.some(id => !seat.main.some(c => c.id === id))) throw new Error('invalid opening');
  }
  const copies = setups.flatMap(setup => [setup.player, setup.opponent].flatMap(s => [...s.main, ...s.extra]));
  for (const node of graph.nodes) if (node.action === 'activate' && !((node.copy && hasText(node.effect)) || hasText(node.unresolved))) throw new Error('activation requires intent');
  for (const node of graph.nodes) if ((node.copy && !copies.some(c => c.id === node.copy)) || (node.timing?.after && !nodes.has(node.timing.after))) throw new Error('missing reference');
  const copyIds = new Set(copies.map(c => c.id));
  for (const node of graph.nodes) for (const id of [...(node.choices ?? []), ...(node.targets ?? []), ...(node.costs ?? []), ...(node.materials ?? [])]) if (!copyIds.has(id)) throw new Error('missing choice copy');
  for (const hint of doc.hints ?? []) if (!nodes.has(hint.node) || hint.prefix.some(id => !nodes.has(id))) throw new Error('missing hint node');
  const adjacency = new Map<string, Map<string, typeof graph.edges>>();
  for (const edge of graph.edges) {
    if (!nodes.has(edge.source) || !nodes.has(edge.target) || edge.variants.some(v => !variants.has(v))) throw new Error('missing reference');
    if (new Set(edge.variants).size !== edge.variants.length) throw new Error('duplicate edge variant');
    for (const variant of edge.variants) {
      if (!adjacency.has(variant)) adjacency.set(variant, new Map());
      const byNode = adjacency.get(variant)!;
      if (!byNode.has(edge.source)) byNode.set(edge.source, []);
      const edges = byNode.get(edge.source)!;
      if (edges.some(e => e.order === edge.order)) throw new Error('duplicate edge order');
      edges.push(edge);
    }
  }
  for (const start of graph.starts) if (!nodes.has(start.node) || !variants.has(start.variant)) throw new Error('missing start');
  for (const goal of graph.goals) {
    if (!nodes.has(goal.node) || !hasText(goal.value)) throw new Error('invalid goal');
    if (goal.kind === 'life_points' && (!goal.seat || (!goal.value || /[^0-9]/.test(goal.value)) || Number(goal.value) > 999999)) throw new Error('invalid life goal');
    if (goal.kind === 'card_in_zone' && (!copyIds.has(goal.value) || !goal.seat || !goal.zone)) throw new Error('invalid card goal');
    if (goal.kind === 'event' && !['summon', 'activate', 'resolve', 'negate', 'move', 'phase', 'other'].includes(goal.value)) throw new Error('invalid event goal');
  }
  const reachable = new Map<string, Set<string>>();
  for (const variant of graph.variants) {
    if (!nodes.has(variant.root)) throw new Error('missing root');
    const seen = new Set<string>(), active = new Set<string>();
    const visit = (id: string): void => {
      if (active.has(id)) throw new Error('cycle');
      if (seen.has(id)) return;
      seen.add(id); active.add(id);
      const edges = adjacency.get(variant.id)?.get(id) ?? [];
      if (nodes.get(id)!.actor === 'opponent' && edges.length > 1) throw new Error('conflicting opponent branches');
      for (const edge of edges) visit(edge.target);
      active.delete(id);
    };
    visit(variant.root);
    reachable.set(variant.id, seen);
    const setup = variant.setup ?? doc.setup;
    const allowed = new Set([setup.player, setup.opponent].flatMap(s => [...s.main, ...s.extra]).map(c => c.id));
    for (const id of seen) {
      const node = nodes.get(id)!;
      for (const ref of [node.copy, ...(node.choices ?? []), ...(node.targets ?? []), ...(node.costs ?? []), ...(node.materials ?? [])]) if (ref && !allowed.has(ref)) throw new Error('invalid variant copy');
    }
    if (graph.starts.some(s => s.variant === variant.id && !seen.has(s.node))) throw new Error('unreachable start');
  }
  if ([...nodes.keys()].some(id => ![...reachable.values()].some(seen => seen.has(id)))) throw new Error('unreachable node');
  const indegree = new Map([...nodes.keys()].map(id => [id, 0]));
  const union = new Map<string, string[]>();
  for (const edge of graph.edges) {
    indegree.set(edge.target, indegree.get(edge.target)! + 1);
    if (!union.has(edge.source)) union.set(edge.source, []);
    union.get(edge.source)!.push(edge.target);
  }
  const queue = [...indegree].filter(([, count]) => count === 0).map(([id]) => id);
  let processed = 0;
  while (queue.length) {
    const node = queue.pop()!; processed++;
    for (const target of union.get(node) ?? []) {
      indegree.set(target, indegree.get(target)! - 1);
      if (indegree.get(target) === 0) queue.push(target);
    }
  }
  if (processed !== nodes.size) throw new Error('cycle across variants');
  for (const node of graph.nodes) {
    const after = node.timing?.after;
    if (!after) continue;
    let earlier = false;
    for (const [variant, seen] of reachable) {
      if (after === node.id || !seen.has(after) || !seen.has(node.id)) continue;
      const pending = [after], visited = new Set<string>();
      while (pending.length) {
        const current = pending.pop()!;
        if (visited.has(current)) continue;
        visited.add(current);
        for (const edge of adjacency.get(variant)?.get(current) ?? []) {
          if (edge.target === node.id) earlier = true;
          pending.push(edge.target);
        }
      }
      if (earlier) break;
    }
    if (!earlier) throw new Error('timing must precede node');
  }
  if ((doc.status === 'playable') !== (doc.recording != null) || (doc.recording && doc.recording.graph_revision !== graph.revision)) throw new Error('invalid recording');
  if (doc.recording) {
    const equal = (a: unknown, b: unknown): boolean => {
      if (a === b) return true;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
      const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
      const keys = Object.keys(left);
      return keys.length === Object.keys(right).length && keys.every(k => Object.hasOwn(right, k) && equal(left[k], right[k]));
    };
    let work = 0;
    const actual = new Map([...variants.keys()].map(id => [id, new Set<string>()]));
    const matchedStarts = new Set<string>();
    for (const path of doc.recording.paths) {
      const variant = variants.get(path.variant);
      if (!variant || !equal(path.setup, variant.setup ?? doc.setup) || path.decisions.length === 0 || path.decisions[0].node !== variant.root || path.decisions[0].edge != null) throw new Error('invalid recording root or setup');
      const allowed = new Set([path.setup.player, path.setup.opponent].flatMap(s => [...s.main, ...s.extra]).map(c => c.id));
      let current = variant.root;
      const ids = new Set<string>(), route: string[] = [], seenPrimary = new Set<string>();
      for (const decision of path.decisions) {
        work += 1 + decision.choices.length + decision.events.length + decision.outcomes.length;
        if (work > 8192 || ids.has(decision.id)) throw new Error('recording work or ids invalid');
        ids.add(decision.id);
        if (decision.node !== current) {
          const edge = (adjacency.get(path.variant)?.get(current) ?? []).find(e => e.id === decision.edge && e.target === decision.node);
          if (!edge) throw new Error('invalid recording transition');
          route.push(edge.id);
        } else if (decision.edge != null) throw new Error('unexpected edge');
        current = decision.node;
        const node = nodes.get(current);
        if (!node || decision.actor !== node.actor || decision.action !== node.action) throw new Error('recorded action mismatch');
        if (!seenPrimary.has(current)) {
          seenPrimary.add(current);
          const resolved = (node.action === 'activate' && !!(node.copy && hasText(node.effect))) || (node.action !== 'other' && !hasText(node.unresolved));
          const primary = decision.choices[0];
          if (resolved && (primary.action !== node.action || (node.copy != null && primary.copy !== node.copy) || (node.effect != null && primary.effect !== node.effect))) throw new Error('primary answer does not match graph action');
        }
        for (const answer of decision.choices) {
          for (const ref of [answer.copy, ...(answer.targets ?? []), ...(answer.costs ?? []), ...(answer.materials ?? [])]) if (ref && !allowed.has(ref)) throw new Error('invalid answer copy');
          if (answer.action === 'activate' && !(answer.copy && hasText(answer.effect))) throw new Error('invalid activation answer');
        }
        if (decision.events.some(e => e.copy && !allowed.has(e.copy)) || decision.checkpoint.zones.some(z => !allowed.has(z.copy))) throw new Error('invalid observed copy');
        if (decision.outcomes.some(o => !graph.goals.some(g => g.id === o.goal && g.node === current))) throw new Error('invalid outcome');
      }
      if ((adjacency.get(path.variant)?.get(current) ?? []).length) throw new Error('recording does not end at leaf');
      const outcomes = path.decisions.flatMap(d => d.outcomes);
      if (graph.goals.some(g => path.decisions.some(d => d.node === g.node) && !outcomes.some(o => o.goal === g.id))) throw new Error('missing goal outcome');
      if (path.outcome.result === 'achieved' && outcomes.some(o => !o.achieved)) throw new Error('contradictory outcome');
      actual.get(path.variant)!.add(JSON.stringify(route));
      for (const start of graph.starts) {
        const prefix = start.prefix ?? [];
        const decision = path.decisions[prefix.length];
        if (start.variant === path.variant && start.expected_prompt && decision && equal(prefix, path.decisions.slice(0, prefix.length).map(d => d.id)) && decision.node === start.node && equal(start.expected_prompt, decision.prompt)) matchedStarts.add(start.id);
      }
    }
    if (matchedStarts.size !== graph.starts.length) throw new Error('unmatched start');
    for (const variant of variants.values()) {
      const expected = new Set<string>();
      const pending: {node: string; route: string[]}[] = [{node: variant.root, route: []}];
      while (pending.length) {
        if (pending.length + expected.size > 64) throw new Error('too many continuations');
        const item = pending.pop()!;
        const edges = adjacency.get(variant.id)?.get(item.node) ?? [];
        if (!edges.length) expected.add(JSON.stringify(item.route));
        else for (const edge of edges) pending.push({node: edge.target, route: [...item.route, edge.id]});
      }
      const got = actual.get(variant.id)!;
      if (expected.size !== got.size || [...expected].some(route => !got.has(route))) throw new Error('incomplete recording coverage');
    }
  }
  return doc;
}
