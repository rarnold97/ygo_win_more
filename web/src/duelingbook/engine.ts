export function parseLinks(markdown: string) {
  let opponent = "";
  const links = new Map<
    string,
    { opponent: string; id: string; match: number; game: number; url: string }
  >();
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^#+\s+vs\s+(.+?)\s*:?\s*$/i.exec(line);
    if (heading) opponent = heading[1];
    for (const [raw] of line.matchAll(
      /https:\/\/(?:www\.)?duelingbook\.com\/replay\?[^\s<>)\]]+/gi,
    )) {
      const params = new URL(raw.replaceAll("&amp;", "&")).searchParams;
      const id = params.get("id") ?? "";
      const match = Number(params.get("match") ?? 1);
      const game = Number(params.get("game") ?? 1);
      if (
        !/^(?:\d+-)?\d+$/.test(id) ||
        ![match, game].every((n) => Number.isSafeInteger(n) && n > 0)
      )
        continue;
      const url =
        "https://www.duelingbook.com/replay?id=" +
        id +
        (match > 1 ? "&match=" + match : "") +
        (game > 1 ? "&game=" + game : "");
      links.set(url, { opponent, id, match, game, url });
    }
  }
  return [...links.values()];
}

export type Move = {
  match: number;
  game: number;
  turn: number;
  player: string;
  action: string;
  card: string;
  seconds: number | null;
};

export function readDuel(data: unknown): Move[] {
  if (
    !data ||
    typeof data !== "object" ||
    !("plays" in data) ||
    !Array.isArray(data.plays) ||
    !data.plays.length
  )
    throw Error("Expected a view-replay JSON response with plays.");
  let match = 1,
    game = 1,
    turn = 0;
  const moves: Move[] = [];
  const known = new Map<number, string>();
  for (const event of data.plays) {
    if (!event || typeof event.play !== "string")
      throw Error("Missing play in duel data.");
    const action = event.play;
    if (action === "Back to RPS" || action === "Begin next duel") {
      if (action === "Back to RPS") {
        match++;
        game = 1;
      } else game++;
      turn = 0;
      known.clear();
      continue;
    }
    if (action === "RPS" || /chat|message/i.test(action)) continue;
    if (action === "Start turn") turn++;
    const name = typeof event.card?.name === "string" ? event.card.name : "";
    if (name && Number.isInteger(event.id)) known.set(event.id, name);
    if (/shuffle/i.test(action)) known.clear();
    moves.push({
      match,
      game,
      turn,
      action,
      player: typeof event.username === "string" ? event.username : "",
      card: name || known.get(event.id) || "",
      seconds: Number.isFinite(event.seconds) ? event.seconds : null,
    });
  }
  if (!moves.length) throw Error("No playable actions found.");
  return moves;
}

// Keep the original indices so an apparent combo can be checked against intervening responses.
export function sequences(moves: Move[]) {
  const lines = new Map<
    string,
    { player: string; turn: number; game: number; steps: number[] }
  >();
  for (const [i, m] of moves.entries()) {
    if (
      !m.player ||
      !m.card ||
      !/summon|activate|declare|flip face.up/i.test(m.action)
    )
      continue;
    const key = JSON.stringify([m.match, m.game, m.turn, m.player]);
    const line = lines.get(key) ?? {
      player: m.player,
      turn: m.turn,
      game: m.game,
      steps: [],
    };
    line.steps.push(i);
    lines.set(key, line);
  }
  return [...lines.values()].filter((l) => l.steps.length > 1);
}

// Count a pair only once per linked match, even if both players repeat it.
export function study(
  links: ReturnType<typeof parseLinks>,
  duels: Record<string, Move[]>,
) {
  const patterns = new Map<string, Set<string>>();
  const report = links
    .filter((link) => duels[link.id])
    .map((link) => {
      const moves = duels[link.id].filter(
        (m) => m.match === link.match && m.game >= link.game,
      );
      const lines = sequences(moves).map((line) => {
        const steps = line.steps.map((i) => ({ move: i + 1, ...moves[i] }));
        for (let i = 1; i < steps.length; i++) {
          const pair = steps
            .slice(i - 1, i + 1)
            .map((s) => s.action + " " + s.card)
            .join(" → ");
          const sources = patterns.get(pair) ?? new Set<string>();
          sources.add(link.url);
          patterns.set(pair, sources);
        }
        return steps;
      });
      return { link, moves, lines };
    });
  const repeated = [...patterns]
    .filter(([, sources]) => sources.size > 1)
    .sort((a, b) => b[1].size - a[1].size)
    .map(([pair, sources]) => ({ pair, sources: [...sources] }));
  return { repeated, report };
}
