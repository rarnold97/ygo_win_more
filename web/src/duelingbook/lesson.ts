import type {
  LessonDocument,
  Node,
  Presentation,
  Seat,
} from "../generated/lesson";
import { parseLinks, readDuel } from "./engine.ts";
import { parseLesson } from "../lessons/document.ts";

type Link = ReturnType<typeof parseLinks>[number];
type Card = { name?: string };
type Player = {
  username?: string;
  user_id?: number;
  start?: number;
  main_total?: number;
  extra_total?: number;
};
type Play = {
  play: string;
  username?: string;
  id?: number;
  card?: Card;
  cards?: Card[];
  zone?: string;
  life?: number;
  seconds?: number;
  hand?: number[];
  deck?: number[];
  prev?: number[];
  player1?: Player;
  player2?: Player;
};
type Response = {
  duel_id?: number;
  player3?: Player;
  player1?: Player;
  player2?: Player;
  plays: Play[];
};

export function replayLinks(source: string) {
  // Page source contains the initial IDs, never the POST response. Don't run scripts.
  const ids = /<script>\s*duelId\s*=\s*(\d+);\s*userId\s*=\s*(\d+);/.exec(
    source,
  );
  return parseLinks(
    ids
      ? "https://www.duelingbook.com/replay?id=" +
          (Number(ids[2]) ? ids[2] + "-" : "") +
          ids[1]
      : source,
  );
}

const phases: Record<string, number> = {
  "Enter DP": 1,
  "Enter SP": 2,
  "Enter M1": 4,
  "Enter BP": 8,
  "Enter M2": 256,
  "Enter EP": 512,
};
const ignored =
  /^(RPS|Initialize cards|Swap cards|Countdown|Thinking|Typing|Good|Stop good|Add watcher|Remove watcher|Stop viewing|Done siding|Siding.*|Permission .*|View .*)$|message|chat/i;

export function replayLessons(
  input: unknown,
  link: Link,
  catalog: Record<string, { id: number; type: number }>,
) {
  readDuel(input);
  const data = input as Response;
  if (data.player3?.username)
    throw Error("Tag duels require more than two seats.");
  const [duelId, userId] = link.id.split("-").reverse();
  if (data.duel_id != null && String(data.duel_id) !== duelId)
    throw Error("Duel ID differs from link.");
  const games = new Map<number, Play[]>();
  let match = 1,
    game = 1;
  for (const p of data.plays) {
    if (p.play === "Back to RPS") {
      match++;
      game = 1;
    } else if (p.play === "Begin next duel") game++;
    if (match !== link.match || game < link.game || ignored.test(p.play))
      continue;
    if (!games.has(game)) games.set(game, []);
    games.get(game)!.push(p);
  }
  if (!games.has(link.game))
    throw Error("Requested match or game missing from replay.");
  const docs: LessonDocument[] = [];
  for (const [number, plays] of games) {
    const intro = plays.find((p) => p.play === "Pick first");
    const boundary = plays[0];
    const events = plays.filter(
      (p) => !["Back to RPS", "Begin next duel", "Pick first"].includes(p.play),
    );
    if (!events.length && number !== link.game) continue;
    // duelStart calls startTurn after simultaneousDraw. Later turns have their own play.
    if (events.length && intro?.username && events[0].play !== "Start turn")
      events.unshift({
        play: "Start turn",
        username: intro.username,
        seconds: intro.seconds,
      });
    if (!events.length || events.length > 512)
      throw Error("Expected 1–512 moves per game.");
    const participants = [
      ...new Set(events.map((p) => p.username).filter(Boolean)),
    ];
    const players = [
      { ...data.player1, ...boundary.player1 },
      { ...data.player2, ...boundary.player2 },
    ];
    const switched = !!userId && String(players[1].user_id) === userId;
    if (switched) players.reverse();
    const pilot = players[0].username ?? participants[0];
    if (!pilot) throw Error("Cannot identify the replay player.");
    const opening = Array.isArray(intro?.cards) ? intro.cards : [];
    const count = opening.length / 2;
    if (!Number.isInteger(count) || count > 6)
      throw Error("Unsupported opening hand layout.");
    const initial: Presentation = { hand: count };
    const seats: Seat[] = [];
    // Physical slots survive DB's changing instance IDs. They are never card passcodes.
    const pieces = new Map<number, number>();
    const names = new Map<number, string>();
    const zones = new Map<number, string>();
    const occupied = new Map<string, number>();
    const positions = new Map<number, number>();
    for (const [side, player] of players.entries()) {
      const seat: Seat = { lp: 8000, main: [], extra: [], opening: [] };
      seats.push(seat);
      const main = Number(player.main_total ?? 40),
        extra = Number(player.extra_total ?? 0);
      if (
        !Number.isInteger(main) ||
        main < count ||
        main > 60 ||
        !Number.isInteger(extra) ||
        extra < 0 ||
        extra > 15
      )
        throw Error("Invalid deck totals.");
      initial["deck" + side] = main - count;
      initial["extra" + side] = extra;
      for (let i = 0; i < main + extra; i++) {
        const piece = side * 100 + (i < main ? i : 60 + i - main);
        if (player.start != null) {
          const id = Number(player.start) + i;
          if (!Number.isSafeInteger(id) || pieces.has(id))
            throw Error("Invalid or overlapping initial card IDs.");
          pieces.set(id, piece);
        }
        zones.set(piece, i < count ? "hand" : i < main ? "deck" : "extra");
        if (side || i >= count) continue;
        const name = opening[(switched ? count : 0) + i]?.name;
        if (typeof name !== "string" || !name) continue;
        names.set(piece, name);
        const passcode = catalog[name]?.id;
        if (!passcode) continue;
        const id = "opening-" + i;
        seat.main.push({ id, passcode });
        seat.opening.push(id);
        initial["card" + i] = passcode;
      }
    }
    let turn = 0;
    const nodes: Node[] = [];
    for (const [i, p] of events.entries()) {
      const play = p.play;
      const side = p.username && p.username !== pilot ? 1 : 0;
      const actor = side ? "opponent" : "player";
      if (play === "Start turn") turn++;
      const meta: Presentation = {
        ...(i === 0 ? initial : {}),
        play,
        turn,
        seconds: Number.isFinite(p.seconds) ? p.seconds! : null,
      };
      const node: Node = {
        id: "move-" + (i + 1),
        actor,
        action: "other",
        presentation: meta,
      };
      nodes.push(node);
      if (/^Shuffle (deck|hand)$/.test(play)) {
        const ids = play === "Shuffle deck" ? p.deck : p.hand;
        const zone = play === "Shuffle deck" ? "deck" : "hand";
        const group = [...zones]
          .filter(([k, z]) => z === zone && Math.floor(k / 100) === side)
          .map(([k]) => k);
        const old = new Map(pieces);
        for (const [id, k] of pieces) if (group.includes(k)) pieces.delete(id);
        if (Array.isArray(ids) && ids.length === group.length) {
          const mapped = ids.map((id, j) => old.get(p.prev?.[j] ?? id));
          const exact =
            new Set(mapped).size === group.length &&
            mapped.every((k) => k != null && group.includes(k));
          ids.forEach((id, j) => pieces.set(id, exact ? mapped[j]! : group[j]));
          if (!exact) for (const k of group) names.delete(k);
        } else for (const k of group) names.delete(k);
      }
      if (Object.hasOwn(phases, play)) {
        meta.phase = phases[play];
        node.action = "phase";
      }
      if (play === "End turn") node.action = "pass";
      if (play === "Life points") {
        if (!Number.isSafeInteger(p.life) || p.life! > 999999)
          throw Error("Invalid life point update.");
        meta.life = Math.max(0, p.life!);
      }
      const instance = p.id == null ? undefined : Number(p.id);
      let piece = instance != null ? pieces.get(instance) : undefined;
      const explicit = typeof p.card?.name === "string" ? p.card.name : "";
      const name = explicit || (piece != null ? names.get(piece) : "") || "";
      const card = catalog[name];
      let to = "",
        position = 1;
      if (
        /^(Normal Summon|SS (ATK|DEF)|OL (ATK|DEF)|Set monster(?! to ST))/i.test(
          play,
        )
      ) {
        to = "monster";
        node.action = play.startsWith("Set") ? "set" : "summon";
        position = node.action === "set" ? 8 : play.includes("DEF") ? 4 : 1;
      } else if (
        /^(Activate (ST|Spell|Field Spell|Pendulum)|Set (ST|Field Spell|monster to ST)|To ST|Set$)/.test(
          play,
        )
      ) {
        to = "spell";
        node.action = play.startsWith("Set")
          ? "set"
          : play.startsWith("Activate")
            ? "activate"
            : "other";
        position = node.action === "set" ? 2 : 1;
      } else if (/^(To GY|To grave|Mill)/i.test(play)) to = "grave";
      else if (/^Banish(?! \d)/.test(play)) {
        to = "banished";
        position = play.includes("FD") ? 2 : 1;
      } else if (/^(Draw card|To hand|Add to hand|Add random card)/.test(play))
        to = "hand";
      else if (/^To ([TB] Deck|top of deck|bottom of deck)/.test(play))
        to = "deck";
      else if (/^To (ED|Extra)/.test(play)) to = "extra";
      else if (
        /^(Flip( monster| Summon)?|To ATK|To DEF|Turn face-down|Move|Change control)$/.test(
          play,
        )
      ) {
        const current = piece == null ? "" : zones.get(piece);
        if (current === "monster" || current === "spell") {
          to = p.zone?.startsWith("S-")
            ? "spell"
            : p.zone?.startsWith("M-")
              ? "monster"
              : current;
          position =
            play === "To DEF"
              ? 4
              : play === "Turn face-down"
                ? to === "monster"
                  ? 8
                  : 2
                : play === "Move" || play === "Change control"
                  ? (positions.get(piece!) ?? 1)
                  : 1;
        }
      } else if (play === "Declare" || play === "Apply effect")
        node.action = "activate";
      if (node.action === "activate")
        node.unresolved =
          "Recorded declaration. Effect resolution is unverified.";
      if (to && piece == null) {
        const candidates = [...zones.keys()].filter(
          (k) => Math.floor(k / 100) === side,
        );
        // Newly assigned draw IDs need a physical deck slot. Only use a name
        // match when it identifies a single copy in the expected source.
        const source =
          /from Extra/.test(play) ||
          ((card?.type & 0x4802040) !== 0 && to === "monster")
            ? "extra"
            : /^(Normal Summon|Activate|Set)|from hand/.test(play) &&
                !play.includes("deck")
              ? "hand"
              : "deck";
        const matches = candidates.filter(
          (k) => !!name && names.get(k) === name && zones.get(k) === source,
        );
        if (matches.length === 1) piece = matches[0];
        else if (source !== "hand" || side === 1 || !name)
          piece = candidates.find(
            (k) => zones.get(k) === source && !names.has(k),
          );
        if (piece != null) {
          meta.inferred = true;
          for (const [id, key] of pieces) if (key === piece) pieces.delete(id);
          if (Number.isSafeInteger(instance)) pieces.set(instance!, piece);
        }
      }
      if (piece != null && explicit) names.set(piece, explicit);
      if (to && piece != null) {
        const owner = Math.floor(piece / 100);
        const target =
          play === "Change control" || / 2$/.test(play)
            ? 1 - side
            : to === "monster" || to === "spell"
              ? side
              : owner;
        let slot = -1;
        if (to === "monster" || to === "spell") {
          const fixed = /^[MS]-([1-5])$/.exec(p.zone ?? "");
          const prefix = target + to;
          if (
            to === "spell" &&
            (play.includes("Field Spell") || card?.type & 0x80000)
          )
            slot = 5;
          else if (to === "monster" && p.zone?.startsWith("Left E")) slot = 5;
          else if (to === "monster" && p.zone?.startsWith("Right E")) slot = 6;
          else if (play.startsWith("Activate Pendulum Left")) slot = 0;
          else if (play.startsWith("Activate Pendulum Right")) slot = 4;
          else if (fixed) slot = Number(fixed[1]) - 1;
          else
            slot =
              [0, 1, 2, 3, 4].find((n) => occupied.get(prefix + n) === piece) ??
              [2, 1, 3, 0, 4].find((n) => !occupied.has(prefix + n)) ??
              -1;
          if (
            slot < 0 ||
            (occupied.has(prefix + slot) &&
              occupied.get(prefix + slot) !== piece)
          )
            to = "";
        }
        if (to) {
          for (const [key, k] of occupied)
            if (k === piece) occupied.delete(key);
          if (slot >= 0) occupied.set(target + to + slot, piece);
          meta.piece = piece;
          meta.to = to;
          meta.side = target;
          meta.slot = slot;
          meta.position = position;
          node.from_zone = zones.get(piece);
          zones.set(piece, to);
          positions.set(piece, position);
        }
      }
      const concealed =
        (position & 10) !== 0 ||
        to === "deck" ||
        to === "extra" ||
        (to === "hand" && (meta.side ?? side) === 1) ||
        (!meta.to &&
          piece != null &&
          (positions.get(piece) ?? 0) & 10 &&
          !/^(Reveal|Declare|Apply effect)/.test(play));
      if (!concealed && card?.id) meta.code = card.id;
      const visibleName = concealed ? "" : name;
      const annotation =
        !meta.to &&
        !meta.phase &&
        meta.life == null &&
        !/^(Start turn|End turn|Admit defeat|Quit duel|Accept draw|Game loss|Match loss|Loss)$/.test(
          play,
        );
      if (annotation) meta.annotation = true;
      node.note = [play, visibleName, meta.life]
        .filter((v) => v != null && v !== "")
        .join(" · ");
    }
    const id = "db-" + link.id + "-m" + link.match + "-g" + number;
    const doc: LessonDocument = {
      format: "ygolesson",
      version: 1,
      id,
      revision: 1,
      status: "draft",
      recording: null,
      title:
        "DuelingBook " +
        link.id +
        " · Match " +
        link.match +
        " · Game " +
        number,
      objective:
        "Follow the recorded line. Text-only steps do not alter the field.",
      provenance: link.url,
      setup: {
        player: seats[0],
        opponent: seats[1],
        first:
          (intro?.username ??
            events.find((p) => p.play === "Start turn")?.username ??
            pilot) === pilot
            ? "player"
            : "opponent",
        seed: 0,
        seed_convention: "ocgcore-u32-v1",
        draw_direction: "first",
        draw_count: 0,
        rules: "duelingbook-replay-v1",
      },
      graph: {
        revision: 1,
        nodes: nodes as [Node, ...Node[]],
        edges: nodes.slice(1).map((n, i) => ({
          id: "step-" + i,
          source: nodes[i].id,
          target: n.id,
          variants: ["line"],
          order: 0,
          kind: "continuation",
        })),
        variants: [
          {
            id: "line",
            name: "Recorded line",
            root: nodes[0].id,
            watch_default: true,
          },
        ],
        starts: [
          { id: "start", name: "Opening", variant: "line", node: nodes[0].id },
        ],
        goals: [],
      },
    };
    docs.push(parseLesson(new TextEncoder().encode(JSON.stringify(doc))));
  }
  return docs;
}
