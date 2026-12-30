/// <reference types="vite/client" />
import { useCallback, useState, useEffect } from "react";
import markdown from "./toon_vs_meta.md?raw";
import { parseLinks } from "./engine";
import "./library.css";
import { NativeLaunch, type CatalogRow } from "../lessons/NativeLaunch";

const links = parseLinks(markdown);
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

const localSite = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(
  location.hostname,
);
type CachedReplay = {
  id: string;
  player: string;
  opponent: string;
  cards: string[];
  moves: number;
  games: number;
  matches: number;
  updatedAt: string;
  lastOpened: string | null;
  opens: number;
};

export function Library() {
  const [catalog, setCatalog] = useState<CatalogRow[] | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/practice", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => setCatalog(data.lessons))
      .catch(() => {
        if (!controller.signal.aborted) setCatalogError(true);
      });
    return () => controller.abort();
  }, []);
  const [selected, setSelected] = useState(links[0]);
  const [game, setGame] = useState(links[0].game);
  const [selections, setSelections] = useState<[string, number, number][]>([]);
  const [cached, setCached] = useState<CachedReplay[] | null>(null);
  const [filters, setFilters] = useState({
    player: "",
    opponent: "",
    card: "",
    date: "",
  });
  const refreshCached = useCallback(async () => {
    if (!localSite) return;
    try {
      const response = await fetch("/api/replays");
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data.selections)) setSelections(data.selections);
      if (Array.isArray(data.replays)) setCached(data.replays);
    } catch {
      /* The static site has no local replay service. */
    }
  }, []);
  useEffect(() => {
    if (!localSite) return;
    void refreshCached();
    const onFocus = () => {
      void refreshCached();
    };
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(onFocus, 30000);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, [refreshCached]);
  const { opponent, url } = selected;
  const gameUrl = new URL(url);
  gameUrl.searchParams.set("game", String(game));
  return (
    <section className="db-library" id="duelingbook">
      {cached !== null && (
        <section className="db-glossary" aria-labelledby="glossary-title">
          <div className="eyebrow">Your local collection</div>
          <h2 id="glossary-title">Replay catalogue</h2>
          {selections.map(([recording, match, game]) => {
            const source =
              "https://www.duelingbook.com/replay?id=" +
              encodeURIComponent(recording) +
              (match > 1 ? "&match=" + match : "") +
              (game > 1 ? "&game=" + game : "");
            return (
              <p key={source}>
                <a href={source} target="_blank" rel="noreferrer">
                  {recording} · Match {match} · Game {game} ↗
                </a>
                {!cached.some((r) => r.id === recording) &&
                  " · Saved link only · Awaiting capture"}
              </p>
            );
          })}
          <div className="db-glossary-filters">
            {(["player", "opponent", "card", "date"] as const).map((field) => (
              <label key={field}>
                {field === "date"
                  ? "Date updated (UTC)"
                  : field[0].toUpperCase() + field.slice(1)}
                <input
                  type={field === "date" ? "date" : "search"}
                  value={filters[field]}
                  onChange={(e) =>
                    setFilters({ ...filters, [field]: e.target.value })
                  }
                />
              </label>
            ))}
            <button
              onClick={() =>
                setFilters({ player: "", opponent: "", card: "", date: "" })
              }
            >
              Clear filters
            </button>
          </div>
          {(() => {
            const visible = cached.filter(
              (r) =>
                r.player.toLowerCase().includes(filters.player.toLowerCase()) &&
                r.opponent
                  .toLowerCase()
                  .includes(filters.opponent.toLowerCase()) &&
                (!filters.card ||
                  r.cards.some((c) =>
                    c.toLowerCase().includes(filters.card.toLowerCase()),
                  )) &&
                (!filters.date || r.updatedAt.startsWith(filters.date)),
            );
            return (
              <>
                <p>
                  {visible.length} of {cached.length} recordings
                </p>
                {visible.length === 0 && (
                  <p>
                    {cached.length === 0
                      ? "No cached recordings yet. Convert a replay with winmore_cli to see its timeline."
                      : "No recordings match these filters."}
                  </p>
                )}
                <div className="db-glossary-list">
                  {visible.map((r) => (
                    <article key={r.id}>
                      <strong>
                        {r.player || "Unknown player"} vs{" "}
                        {r.opponent || "Unknown opponent"}
                      </strong>
                      <div>Recording {r.id}</div>
                      <p>{r.cards.join(", ") || "No named cards"}</p>
                      <small>
                        {r.moves} {r.moves === 1 ? "move" : "moves"} · {r.games}{" "}
                        {r.games === 1 ? "game" : "games"} · {r.matches}{" "}
                        {r.matches === 1 ? "match" : "matches"}
                        <br />
                        Updated {r.updatedAt.slice(0, 10)} ·{" "}
                        {r.lastOpened
                          ? `Last opened ${r.lastOpened.slice(0, 10)}`
                          : "Never opened"}{" "}
                        · {r.opens} {r.opens === 1 ? "open" : "opens"}
                      </small>
                      <div className="db-controls">
                        <a
                          href={`https://www.duelingbook.com/replay?id=${encodeURIComponent(r.id)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Source ↗
                        </a>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            );
          })()}
        </section>
      )}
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
              setGame(links.find((l) => l.opponent === e.target.value)!.game);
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
              setGame(links.find((l) => l.url === e.target.value)!.game);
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
        <label>
          Game{" "}
          <input
            type="number"
            min="1"
            value={game}
            onChange={(e) => setGame(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>
        <a href={gameUrl.href} target="_blank" rel="noreferrer">
          Open Duelingbook ↗
        </a>
      </div>
      <aside>
        <strong>What to watch for · Toon Masterclass</strong>
        <p>{prompts[opponent]}</p>
      </aside>
      <h2>Native playback</h2>
      {catalogError ? (
        <p role="alert">Local playback server unavailable.</p>
      ) : catalog === null ? (
        <p>Loading playback catalogue…</p>
      ) : (
        (() => {
          const row = catalog.find(
            (item) =>
              item.id === `db-${selected.id}-m${selected.match}-g${game}`,
          );
          const source = new URL(selected.url);
          source.searchParams.set("game", String(game));
          return row ? (
            <NativeLaunch key={`${row.id}/${row.revision}`} row={row} />
          ) : (
            <>
              <p>This game has not been prepared yet.</p>
              <p>Prepare it with:</p>
              <code>{`./winmore_cli convert '${source.href}' --json recording.json --art`}</code>
            </>
          );
        })()
      )}
    </section>
  );
}
