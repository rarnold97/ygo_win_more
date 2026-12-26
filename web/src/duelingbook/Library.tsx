/// <reference types="vite/client" />
import { useState, useEffect, useMemo } from "react";
import markdown from "./toon_vs_meta.md?raw";
import { parseLinks, readDuel, sequences, study, type Move } from "./engine";
import type { Card } from "../generated/content";
import demo from "./demo.json";
import { cardFrame, demoTypes } from "./frames";
import { replayLessons } from "./lesson";
import "./library.css";

const links = parseLinks(markdown);
const examples = readDuel(demo);
const prompts: Record<string, string> = {
  "Toon Variants":
    "Lessons 41–42 · Identify the variant first. Against Pure Toon, watch for Perfect Toon World banishing Rabbit. When Rabbit returns, check whether Veiler is still available before Mind Scan resolves.",
  Unchained:
    "Lesson 40 · Going second, follow Rabbit into Cat. Does the pilot hold Cat’s tribute until the opponent commits a Link effect? Compare the result with using removal immediately.",
  Witchcrafter:
    "Lesson 17 · When removal hits Rabbit or Cat, check whether the pilot saved Illusionist to bring it back. Watch for a delayed Cat tribute after the opponent spends removal.",
  Elfnote:
    "Lesson 43 · Track Lucina’s bounce. If Rabbit returns to hand, check for another Normal Summon. If Fortuna returns Perfect Toon World, count the searches already used before it is replayed.",
  Rogue:
    "Lesson 26 · Identify the opponent’s engine and the first interruption. Which search or summon changes once the pilot knows the matchup?",
};

type ReplayCard = { type: number; id: number; text: string; art?: string };

export function Library({
  cards,
  onCard,
  homeHref,
  demoHref,
}: {
  cards: Card[];
  onCard: (card: Card) => void;
  homeHref: string;
  demoHref: string;
}) {
  const [sample, setSample] = useState(
    new URLSearchParams(location.search).get("demo") === "toon" ? 1 : 0,
  );
  const [selected, setSelected] = useState(links[0]);
  // Keep the original files in memory only. The saved study timeline omits
  // opening hands and instance IDs, so it cannot reconstruct a field.
  const [responses, setResponses] = useState<Record<string, File>>({});

  const [duels, setDuels] = useState<Record<string, Move[]>>(() => {
    try {
      return JSON.parse(sessionStorage.getItem("duelingbook.moves.v1") ?? "{}");
    } catch {
      return {};
    }
  });
  const [error, setError] = useState("");
  const { id, opponent, url } = selected;
  const { report, repeated } = useMemo(() => study(links, duels), [duels]);
  const moves = report.find((r) => r.link.url === url)?.moves;
  if (sample)
    return (
      <section className="db-library" id="duelingbook">
        <div className="eyebrow">Offline demo · Two simulated openings</div>
        <h1>Toon vs. Ash Blossom</h1>
        <p>
          Both examples start with Toon Bookmark. Watch how the pilot responds
          to Ash Blossom, then compare the other line. These are scripted
          examples for testing playback.
        </p>
        <div className="db-controls">
          <button aria-pressed={sample === 1} onClick={() => setSample(1)}>
            Match 1 · Chain Called by the Grave
          </button>
          <button aria-pressed={sample === 2} onClick={() => setSample(2)}>
            Match 2 · Use a second search
          </button>
          <a href={homeHref}>Replay library</a>
        </div>
        <Timeline
          key={sample}
          moves={examples.filter((m) => m.match === sample)}
          cards={cards}
          onCard={onCard}
        />
      </section>
    );
  return (
    <section className="db-library" id="duelingbook">
      <div className="eyebrow">Duelingbook · December 2026</div>
      <h1>Toon replay study</h1>
      <p>
        {links.length} match links across {new Set(links.map((l) => l.id)).size}{" "}
        recordings · Toon Masterclass, lesson 63
      </p>
      <div className="db-controls">
        <label>
          Opponent
          <select
            value={opponent}
            onChange={(e) => {
              setSelected(links.find((l) => l.opponent === e.target.value)!);
              setError("");
            }}
          >
            {[...new Set(links.map((l) => l.opponent))].map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        <label>
          Recording
          <select
            value={url}
            onChange={(e) => {
              setSelected(links.find((l) => l.url === e.target.value)!);
              setError("");
            }}
          >
            {links
              .filter((l) => l.opponent === opponent)
              .map((l) => (
                <option key={l.url} value={l.url}>
                  {l.id} · Match {l.match}
                  {l.game > 1 && " · Game " + l.game}
                </option>
              ))}
          </select>
        </label>
        <a href={url} target="_blank" rel="noreferrer">
          Open Duelingbook ↗
        </a>
      </div>
      <aside>
        <strong>What to watch for · Toon Masterclass</strong>
        <p>{prompts[opponent]}</p>
      </aside>
      <h2>Offline playback</h2>
      <a href={demoHref}>Try the simulated demo</a>
      <p>
        Load saved replay JSON files from your computer. Imported moves stay in
        this browser tab until you close it.
      </p>
      {!moves && (
        <p>No saved moves for this recording. Select a JSON file to begin.</p>
      )}
      <label>
        Response for {id}{" "}
        <input
          type="file"
          multiple
          accept=".json,application/json"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            if (!files.length) return;
            e.target.value = "";
            try {
              const imported: Record<string, Move[]> = {};
              const sources: Record<string, File> = {};
              for (const file of files) {
                const recording = links.find(
                  (l) => file.name === l.id + ".json",
                )?.id;
                if (!recording && files.length > 1)
                  throw Error(
                    "For bulk import select only recording files named by ID. Exclude study.json.",
                  );
                const target = recording ?? id;
                const data = JSON.parse(await file.text());
                if (
                  data.duel_id != null &&
                  String(data.duel_id) !== target.split("-").at(-1)
                )
                  throw Error("Duel ID differs from the selected recording.");
                imported[target] = readDuel(data);
                sources[target] = file;
              }
              const next = { ...duels, ...imported };
              setDuels(next);
              setResponses({ ...responses, ...sources });
              if (!imported[id])
                setSelected(links.find((l) => imported[l.id])!);
              try {
                sessionStorage.setItem(
                  "duelingbook.moves.v1",
                  JSON.stringify(next),
                );
                setError("");
              } catch {
                setError(
                  "Moves loaded for this view only. Browser storage is unavailable or full.",
                );
              }
            } catch (err) {
              setError(
                err instanceof SyntaxError
                  ? "Invalid JSON. Save the response body, not the page source."
                  : String(err),
              );
            }
          }}
        />
      </label>
      {moves && (
        <div className="db-controls">
          {responses[id] ? (
            Array.from(new Set(moves.map((m) => m.game))).map((game) => (
              <button
                key={game}
                onClick={async () => {
                  try {
                    const index = await fetch("/replay-frames.json");
                    if (!index.ok) throw Error("Card index unavailable.");
                    const catalog: Record<string, ReplayCard> =
                      await index.json();
                    for (const card of cards) {
                      if (card.resolution === "resolved" && !catalog[card.name])
                        catalog[card.name] = {
                          id: card.id,
                          type: 0,
                          text: card.text ?? "",
                        };
                    }
                    const [lesson] = replayLessons(
                      JSON.parse(await responses[id].text()),
                      { ...selected, game },
                      catalog,
                    );
                    const anchor = document.createElement("a");
                    anchor.href = URL.createObjectURL(
                      new Blob([JSON.stringify(lesson)], {
                        type: "application/json",
                      }),
                    );
                    anchor.download = lesson.id + ".ygolesson";
                    anchor.click();
                    setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
                    setError("");
                  } catch (err) {
                    setError(String(err));
                  }
                }}
              >
                Download game {game} .ygolesson
              </button>
            ))
          ) : (
            <span>Reopen the JSON file to export a 3D replay.</span>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {report.length > 0 && (
        <p>
          {Object.keys(duels).length} recordings loaded · {repeated.length}{" "}
          repeated action pairs across matches
        </p>
      )}
      {repeated.length > 0 && (
        <details>
          <summary>Compare repeated pairs from either player</summary>
          {repeated.map(({ pair, sources }) => (
            <div key={pair}>
              {pair}
              <div className="db-controls">
                {sources.map((source) => {
                  const target = links.find((l) => l.url === source)!;
                  return (
                    <button key={source} onClick={() => setSelected(target)}>
                      {target.opponent} · {target.id} · M{target.match}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </details>
      )}
      {moves &&
        (moves.length ? (
          <Timeline cards={cards} onCard={onCard} key={url} moves={moves} />
        ) : (
          <p role="alert">
            This recording has no moves for the requested match and game.
          </p>
        ))}
    </section>
  );
}

function Timeline({
  moves,
  cards,
  onCard,
}: {
  moves: Move[];
  cards: Card[];
  onCard: (card: Card) => void;
}) {
  const [catalog, setCatalog] = useState(new Map<string, ReplayCard>());
  const guideCards = useMemo(
    () => new Map(cards.map((card) => [card.name, card])),
    [cards],
  );
  useEffect(() => {
    const controller = new AbortController();
    fetch("/replay-frames.json", { signal: controller.signal })
      .then((response) => response.json())
      .then((data: Record<string, ReplayCard>) =>
        setCatalog(new Map(Object.entries(data))),
      )
      .catch((error) => {
        if (!controller.signal.aborted)
          console.warn("Card frame index unavailable", error);
      });
    return () => controller.abort();
  }, []);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const current = Math.min(index, moves.length - 1);
  const move = moves[current];
  useEffect(() => {
    if (!playing) return;
    if (current === moves.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setIndex(current + 1), 1200);
    return () => clearTimeout(timer);
  }, [playing, current, moves.length]);
  return (
    <>
      <h3>
        Game {move.game} · {move.turn ? "Turn " + move.turn : "Setup"} · Move{" "}
        {current + 1} of {moves.length}
      </h3>
      <strong>
        {move.player} · {move.action} {move.card}{" "}
        {move.seconds !== null && "(" + move.seconds + "s)"}
      </strong>
      <input
        aria-label="Move"
        type="range"
        min={0}
        max={moves.length - 1}
        value={current}
        onChange={(e) => {
          setPlaying(false);
          setIndex(Number(e.target.value));
        }}
      />
      <div className="db-controls">
        <button
          disabled={!current}
          onClick={() => {
            setPlaying(false);
            setIndex(current - 1);
          }}
        >
          Previous
        </button>
        <button
          onClick={() => {
            if (current === moves.length - 1) setIndex(0);
            setPlaying(!playing);
          }}
        >
          {playing
            ? "Pause"
            : current === moves.length - 1
              ? "Restart"
              : "Play moves"}
        </button>
        <button
          disabled={current === moves.length - 1}
          onClick={() => {
            setPlaying(false);
            setIndex(current + 1);
          }}
        >
          Next
        </button>
      </div>
      <h3>Candidate sequences</h3>
      <p>
        Named summons, activations and declarations by player and turn. Select a
        step to check responses in the full timeline. Missing names are skipped.
        These lines do not confirm resolution.
      </p>
      {sequences(moves).map((line) => (
        <div key={line.steps[0]}>
          <strong>
            G{line.game} · T{line.turn} · {line.player}
          </strong>
          <div className="db-sequence">
            {line.steps.map((i) => {
              const name = moves[i].card;
              const local = catalog.get(name);
              const guide = guideCards.get(name);
              const type = local?.type ?? demoTypes[name] ?? 0;
              const frame = type
                ? cardFrame(type)
                : (guide?.card_type ?? "Unknown");
              const card = local
                ? {
                    ...guide,
                    id: local.id,
                    name,
                    text: local.text || guide?.text,
                    art: local.art ?? guide?.art,
                    card_type: guide?.card_type ?? frame,
                  }
                : guide;
              return (
                <div
                  key={i}
                  className="db-sequence-tile"
                  data-frame={frame}
                  data-selected={current === i}
                >
                  <button
                    aria-pressed={current === i}
                    onClick={() => {
                      setPlaying(false);
                      setIndex(i);
                    }}
                  >
                    {card?.art && (
                      <img
                        src={card.art}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.hidden = true;
                        }}
                      />
                    )}
                    <span>
                      {moves[i].action} · <b>{name}</b>
                    </span>
                  </button>
                  <div className="db-sequence-details">
                    <small>{frame}</small>
                    {card?.text && (
                      <a
                        href="#card-details"
                        aria-label={"Read full effect for " + name}
                        onClick={(event) => {
                          event.preventDefault();
                          setPlaying(false);
                          onCard(card);
                        }}
                      >
                        Full effect
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}
