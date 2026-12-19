import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Card,
  Dataset,
  Deck,
  Finding,
  Guide,
  Source,
} from "./generated/content";
import { CardTile } from "./CardTile";
import type { ReplayBundle } from "./generated/replay";
import { ReplayView } from "./replay/ReplayView";
import { ComboView } from "./ComboView";
import { DeckView } from "./DeckView";
import { cardStat, Glossary } from "./Glossary.tsx";
import { matchCombos } from "./matching";
const nav = [
  ["overview", "Field notes"],
  ["post-banlist", "Post-banlist strategy"],
  ["engines", "The engines"],
  ["combos", "Combo lab"],
  ["interaction", "Through interaction"],
  ["endboard", "Your endboard"],
  ["second", "Going second"],
  ["decklists", "Decklists"],
  ["sources", "Sources"],
] as const;
export default function App() {
  const traversing = useRef(false);
  const sidebarNavigation = useRef(false);
  const previousHash = useRef(window.location.hash);
  const [hash, setHash] = useState(() => window.location.hash);
  const [data, setData] = useState<Dataset | null>(null);
  const [replayBundle, setReplayBundle] = useState<ReplayBundle>({ replays: [] });
  const [findings, setFindings] = useState<Finding[]>([]);
  const [loadError, setLoadError] = useState("");
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCard = useCallback((card: Card) => setSelectedCard(card), []);
  const [selectedGuideId, setSelectedGuideId] = useState("");
  const [comboId, setComboId] = useState("");
  const [mode, setMode] = useState<"current" | "historical">("historical");
  const [search, setSearch] = useState("");
  const [cardSearch, setCardSearch] = useState("");
  const [hand, setHand] = useState<number[]>([]);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [direction, setDirection] = useState("all");
  useEffect(() => {
    const syncHash = () => { setHash(window.location.hash); sidebarNavigation.current = false; };
    const onPopState = () => { traversing.current = !sidebarNavigation.current; };
    window.addEventListener("hashchange", syncHash);
    window.addEventListener("popstate", onPopState);
    return () => { window.removeEventListener("hashchange", syncHash); window.removeEventListener("popstate", onPopState); };
  }, []);
  useEffect(() => {
    if (!data) return;
    if (hash === "#glossary") {
      document.getElementById("glossary-title")?.scrollIntoView({ behavior: "instant", block: "start" });
    } else if (traversing.current && previousHash.current === "#glossary" && typeof history.state?.guideScrollY === "number") {
      window.scrollTo({ top: history.state.guideScrollY, behavior: "instant" });
    } else if ((previousHash.current === hash || previousHash.current === "#glossary") && hash && hash !== "#main-content") {
      document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "instant", block: "start" });
    }
    previousHash.current = hash;
    traversing.current = false;
  }, [hash, data]);
  useEffect(() => {
    fetch("/generated/replays.json")
      .then((r) => r.ok ? r.json() : { replays: [] })
      .then(setReplayBundle)
      .catch(() => setReplayBundle({ replays: [] }));
    Promise.all([
      fetch("/generated/content.json").then((r) => {
        if (!r.ok) throw Error("Guide data missing; run the Python build.");
        return r.json();
      }),
      fetch("/generated/findings.json").then((r) => {
        if (!r.ok) throw Error("Findings report missing; rebuild the guide.");
        return r.json();
      }),
    ])
      .then(([content, report]) => {
        setData(content);
        setFindings(report);
      })
      .catch((reason) => setLoadError(String(reason)));
  }, []);
  useEffect(() => {
    if (!selectedCard) return;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, [selectedCard]);
  if (loadError)
    return (
      <main className="load-error">
        <h1>Guide unavailable</h1>
        <p role="alert">{loadError}</p>
      </main>
    );
  if (!data)
    return (
      <main className="load-error">
        <p>Opening your field guide…</p>
      </main>
    );
  const cards = data.cards ?? [],
    sources = data.sources ?? [],
    guide: Guide | undefined =
      data.guides?.find((g) => g.id === selectedGuideId) ?? data.guides?.[0];
  if (!guide) return <main>No guides generated.</main>;
  const postBanlist = Boolean(guide.sections?.some((s) => s.id === "post-banlist"));
  const activeMode = postBanlist ? "current" : mode;
  const matches = matchCombos(hand, deck, guide, activeMode, cards);
  const available = (guide.combos ?? []).filter(
    (c) => activeMode === "historical" || matches.some((m) => m.comboId === c.id),
  );
  const filtered = available.filter(
    (c) =>
      (direction === "all" || c.direction === direction) &&
      (!search ||
        `${c.title} ${c.variant} ${(c.starters ?? []).map((id) => cards.find((card) => card.id === id)?.name).join(" ")}`
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const combo = filtered.find((c) => c.id === comboId) ?? filtered[0];
  const selectedMatch = matches.find((m) => m.comboId === combo?.id);
  const portrait = cards.find((c) => c.id === guide.hero_cards?.[0]);
  const background = cards.find((c) => c.id === guide.hero_cards?.[1]);
  const section = (id: string) => guide.sections?.find((s) => s.id === id);
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById("main-content")?.focus(); }}>
        Skip to content
      </a>
      <aside className="sidebar">
        <a className="brand" href="#overview">
          <span className="brand-mark">↗</span>
          <span>
            THE
            <br />
            FIELD GUIDE
          </span>
        </a>
        <div className="sidebar-label">COMPETITIVE STUDY / 001</div>
        <nav aria-label="Guide sections" onClickCapture={(event) => {
          const link = (event.target as Element).closest("a");
          if (link && link.hash !== window.location.hash && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) sidebarNavigation.current = true;
        }}>
          {nav.filter(([id]) => id !== "post-banlist" || postBanlist).map(([id, label], i) => (
            <a href={`#${id}`} key={id}>
              <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              {label}
            </a>
          ))}
          <a href="#glossary" onClick={() => { if (hash !== "#glossary") history.replaceState({ ...history.state, guideScrollY: window.scrollY }, ""); }}><span aria-hidden="true">↗</span>Card Glossary</a>
        </nav>
        <div className="sidebar-bottom">
          <span className="status-dot" /> TCG ADVANCED ONLY
          <br />
          <small>
            Snapshot · 28 OCT 2026
            <br />
            Source-linked. Practice-focused.
          </small>
        </div>
      </aside>
      <main id="main-content" tabIndex={-1}>
        <div hidden={hash === "#glossary"}>
        <div className="topline">
          <span>DECK ARCHIVE / {guide.title}</span>
          {(data.guides?.length ?? 0) > 1 && (
            <select
              aria-label="Select guide"
              value={guide.id}
              onChange={(e) => {
                setSelectedGuideId(e.target.value);
                setComboId("");
                setHand([]);
                setDeck(null);
              }}
            >
              {data.guides?.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </select>
          )}
          <a href="/generated/combos.xlsx" download>
            ↓ Combo workbook
          </a>
        </div>
        <section id="overview" className="hero">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="pill">FIELD GUIDE 001</span> TCG ADVANCED ·
              {postBanlist ? "POST-BANLIST STRATEGY" : "HISTORICAL STUDY"}
            </div>
            <h1>{guide.title}</h1>
            <p className="hero-subtitle">
              Start with a plan.
              <br />
              <em>End with options.</em>
            </p>
            <p className="hero-description">{guide.intro}</p>
            <div className="hero-actions">
              <a className="primary" href="#combos">
                Enter the combo lab <span>↗</span>
              </a>
              <a className="quiet-link" href="#decklists">
                Explore the decklists →
              </a>
            </div>
            <div className="hero-stats">
              <div>
                <strong>{guide.combos?.length ?? 0}</strong>
                <span>teaching routes</span>
              </div>
              <div>
                <strong>
                  {guide.combos?.reduce(
                    (n, c) =>
                      n +
                      (c.branches ?? []).filter(
                        (b) => b.category === "interruption",
                      ).length,
                    0,
                  )}
                </strong>
                <span>interaction forks</span>
              </div>
              <div>
                <strong>
                  {String(
                    (data.decks ?? []).filter((d) =>
                      d.sources?.some(
                        (id) =>
                          sources.find((s) => s.id === id)?.kind ===
                          "tournament",
                      ),
                    ).length,
                  ).padStart(2, "0")}
                </strong>
                <span>tournament lists</span>
              </div>
            </div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="hero-art-label">THE ENGINE IS A RELAY.</div>
            {background?.art && (
              <img className="hero-card back" src={background.art} alt="" />
            )}
            {portrait?.art && (
              <img className="hero-card front" src={portrait.art} alt="" />
            )}
            <span className="art-caption">
              {portrait?.name}
              <br />
              <small>{guide.subtitle}</small>
            </span>
          </div>
        </section>
        <div className="format-notice">
          <span className="notice-icon">!</span>
          <div>
            <strong>Know which format you’re studying.</strong>
            <p>
              {guide.warnings?.[1] ??
                guide.warnings?.[0] ??
                "Source-linked teaching is not gameplay or legality certification."}
            </p>
            <a href="#source-banlist">Read the official restriction source →</a>
          </div>
        </div>
        <section className="section-block">
          <div className="section-kicker">01 / THE GAMEPLAN</div>
          <h2>{section("overview")?.title}</h2>
          <p className="lead">{section("overview")?.body}</p>
          <div className="relay-strip">
            {(guide.pathway ?? []).map(({ title, description }, i) => (
              <div key={title}>
                <span>{String(i + 1).padStart(2, "0")}</span>
                <strong>{title}</strong>
                <small>{description}</small>
              </div>
            ))}
          </div>
        </section>
        <section id="engines" className="section-block">
          <div className="section-heading">
            <div>
              <div className="section-kicker">02 / ENGINE ROOM</div>
              <h2>Know what each piece is for.</h2>
            </div>
            <span className="muted">Tap any card for its local text ↗</span>
          </div>
          <p>{section("engines")?.body}</p>
          <div className="engine-grid">
            {(guide.engine_groups ?? []).map(
              ({ title, description, cards: groupCards }) => (
                <article className="engine-panel" key={title}>
                  <span className="eyebrow">{title}</span>
                  <h3>{description}</h3>
                  <div className="inline-cards">
                    {(groupCards ?? [])
                      .map((id) => cards.find((c) => c.id === id))
                      .filter((c): c is Card => !!c)
                      .map((card) => (
                        <CardTile key={card.id} card={card} onCard={onCard} />
                      ))}
                  </div>
                </article>
              ),
            )}
          </div>
        </section>
        <section id="combos" className="section-block combo-section">
          <div className="section-heading">
            <div>
              <div className="section-kicker">03 / COMBO LAB</div>
              <h2>Find the line. Understand the fork.</h2>
            </div>
            <a href="/generated/combos.xlsx" download>
              ↓ XLSX
            </a>
          </div>
          <p>
            Authored routes, not a universal solver. Full lines and tactical
            bridge endpoints are labeled. Source-checked does not mean
            judge-certified.
          </p>
          {!postBanlist && <div className="segmented scope-switch">
            <button
              aria-pressed={mode === "historical"}
              onClick={() => setMode("historical")}
            >
              Historical study
            </button>
            <button
              aria-pressed={mode === "current"}
              onClick={() => setMode("current")}
            >
              Current recommendations
            </button>
          </div>}
          <details className="hand-helper">
            <summary>
              Opening-hand helper <span>{hand.length} selected</span>
            </summary>
            <p>
              Select copies to test authored requirements.{" "}
              {deck
                ? `Checking against ${deck.title}.`
                : "No deck selected: matches are provisional until Deck/Extra prerequisites are checked."}
            </p>
            <label>
              Find cards
              <input
                value={cardSearch}
                onChange={(e) => setCardSearch(e.target.value)}
                placeholder="Search name or transcript alias"
              />
            </label>
            <div className="hand-search">
              {cards
                .filter((c) =>
                  `${c.name} ${c.aliases?.join(" ")}`
                    .toLowerCase()
                    .includes(cardSearch.toLowerCase()),
                )
                .slice(0, 16)
                .map((c) => (
                  <button
                    key={c.id}
                    disabled={
                      hand.length >= 6 ||
                      hand.filter((id) => id === c.id).length >= 3
                    }
                    onClick={() => setHand([...hand, c.id])}
                  >
                    {c.name}
                    <span> +</span>
                  </button>
                ))}
            </div>
            <div className="hand-chips">
              {hand.map((id, i) => (
                <button
                  key={i}
                  onClick={() => setHand(hand.filter((_, j) => j !== i))}
                >
                  {cards.find((c) => c.id === id)?.name ?? id} ×
                </button>
              ))}
              <button onClick={() => setHand([])}>Clear hand</button>
            </div>
            {hand.length > 0 && (
              <div className="match-results">
                {matches.filter((m) => m.eligible).length} authored matches{" "}
                {matches
                  .filter((m) => m.eligible)
                  .map((m) => (
                    <button
                      key={m.comboId}
                      onClick={() => setComboId(m.comboId)}
                    >
                      {guide.combos?.find((c) => c.id === m.comboId)?.title}
                      {m.missingDeckVerification ? " · provisional" : ""}
                    </button>
                  ))}
                {!matches.some((m) => m.eligible) && (
                  <p>
                    No known authored route for this hand and scope. No play is
                    being inferred.
                  </p>
                )}
              </div>
            )}
          </details>
          {postBanlist && available.length === 0 ? (
            <div className="empty-state">
              <h3>No verified post-banlist combo routes yet.</h3>
              <p>See the <a href="#post-banlist">dated strategy notes</a> for the updated lines and their limitations.</p>
            </div>
          ) : mode === "current" && filtered.length === 0 ? (
            <div className="empty-state">
              <span>↗</span>
              <h3>No current-format routes certified.</h3>
              <p>
                The authored historical lines are not certified against this TCG
                Advanced snapshot. Browse historical study for sequencing; do
                not treat those endpoints as current tournament recommendations.
              </p>
            </div>
          ) : (
            <>
              <div className="library-tools">
                <input
                  aria-label="Search combo routes"
                  placeholder="Search a starter or route…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <label>
                  Turn
                  <select
                    value={direction}
                    onChange={(e) => setDirection(e.target.value)}
                  >
                    <option value="all">All authored turns</option>
                    <option value="first">Going first</option>
                    <option value="second">Going second</option>
                  </select>
                </label>
                <span>{filtered.length} routes</span>
              </div>
              <div className="combo-layout">
                <div className="route-index">
                  {filtered.map((c, i) => (
                    <button
                      aria-pressed={c.id === combo?.id}
                      key={c.id}
                      onClick={() => setComboId(c.id)}
                    >
                      <span className="route-number">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span>
                        <strong>{c.title}</strong>
                        <small>
                          {c.steps.length} steps · {c.legality}
                        </small>
                      </span>
                      <span>↗</span>
                    </button>
                  ))}
                </div>
                <div>
                  {combo && (
                    <>
                      {hand.length > 0 &&
                        selectedMatch &&
                        !selectedMatch.eligible && (
                          <p className="route-warning">
                            This selected route does not match the hand:{" "}
                            {selectedMatch.unmetRequirements.join("; ")}
                          </p>
                        )}
                      {(replayBundle.replays ?? [])
                        .filter((r) => r.guide_id === guide.id && r.combo_id === combo.id)
                        .map((replay) => (
                          <ReplayView key={replay.id} replay={replay} cards={cards} bundle={replayBundle} />
                        ))}
                      <ComboView
                        key={`${guide.version}:${combo.id}`}
                        combo={combo}
                        cards={cards}
                        sources={sources}
                        onCard={onCard}
                        version={guide.version}
                        selectedMatch={hand.length > 0 ? selectedMatch : undefined}
                      />
                    </>
                  )}
                  {!combo && <p>No authored routes match these filters.</p>}
                </div>
              </div>
            </>
          )}
        </section>
        {["post-banlist", "interaction", "endboard", "second", "post-banlist-chess", "post-banlist-mirror", "follow-up", "variants"].map(
          (id, i) => {
            const s = section(id);
            return s ? (
              <section
                id={id}
                key={id}
                className="section-block strategy-section"
              >
                <div>
                  <div className="section-kicker">
                    {String(i + 4).padStart(2, "0")} / FIELD NOTES
                  </div>
                  <h2>{s.title}</h2>
                  <p>{s.body}</p>
                  <div className="citation-line">
                    {s.citations?.map((id) => (
                      <a key={id} href={`#source-${id}`}>
                        Source:{" "}
                        {sources.find((source) => source.id === id)?.title} ↗
                      </a>
                    ))}
                  </div>
                </div>
                <div className="inline-cards">
                  {s.cards
                    ?.slice(0, 4)
                    .map((id) => cards.find((c) => c.id === id))
                    .filter((c): c is Card => !!c)
                    .map((c) => (
                      <CardTile key={c.id} card={c} onCard={onCard} />
                    ))}
                </div>
              </section>
            ) : null;
          },
        )}
        <section id="decklists" className="section-block">
          <div className="section-kicker">09 / INDEPENDENT EVIDENCE</div>
          <h2>Compare lists. Don’t confuse variants.</h2>
          <p>
            Published tournament evidence supplements the guide; it does not
            silently rewrite source teaching. TCG Advanced only, with known
            legality conflicts exposed.
          </p>
          <DeckView
            decks={data.decks ?? []}
            cards={cards}
            sources={sources}
            findings={findings}
            evidenceNotes={guide.evidence_notes ?? []}
            onCard={onCard}
            onDeck={setDeck}
          />
        </section>
        <section id="sources" className="section-block">
          <div className="section-kicker">10 / RESEARCH DESK</div>
          <h2>Follow the evidence.</h2>
          <p>
            Original summaries from your supplied transcript. No full transcript
            or raw tournament HTML is published here. Sources, dates and review
            limits travel with the guide.
          </p>
          <div className="downloads">
            <a href="/generated/combos.xlsx" download>
              Combo workbook (.xlsx) ↓
            </a>
            <a href="/generated/csv/Steps.csv" download>
              Steps (.csv) ↓
            </a>
            <a href="/generated/content.json" download>
              Canonical guide (.json) ↓
            </a>
          </div>
          <div className="source-list">
            {sources.map((s: Source) => (
              <details id={`source-${s.id}`} key={s.id}>
                <summary>
                  <span className="source-kind">{s.kind}</span>
                  {s.title}
                </summary>
                <p>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.url} ↗
                    </a>
                  ) : (
                    <code>{s.path}</code>
                  )}
                </p>
                {s.start_line && (
                  <p>
                    Transcript lines {s.start_line}–{s.end_line}
                  </p>
                )}
                <p>
                  Retrieved {s.retrieved}{" "}
                  {s.source_date ? ` · source date ${s.source_date}` : ""}
                </p>
                <p>{s.notes}</p>
                {s.sha256 && <p className="checksum">SHA-256 {s.sha256}</p>}
              </details>
            ))}
          </div>
        </section>
        <footer>
          THE FIELD GUIDE / TCG ADVANCED
          <br />
          <small>
            Unofficial preparation tool. Yu-Gi-Oh! names and artwork belong to
            their respective owners. Local artwork is not licensed for public
            redistribution by this project. No guaranteed wins. No judge
            certification.
          </small>
        </footer>
        </div>
        {hash === "#glossary" && <Glossary cards={cards} decks={data.decks ?? []} onCard={onCard} />}
      </main>
      {selectedCard && (
        <dialog
          ref={dialogRef}
          onCancel={(event) => { event.preventDefault(); dialogRef.current?.close(); setSelectedCard(null); }}
          className="card-dialog"
          aria-label={selectedCard.name}
        >
          <div
            className="dialog-backdrop"
            onClick={() => { dialogRef.current?.close(); setSelectedCard(null); }}
          />
          <div className="dialog-shell">
            <button
              className="dialog-close"
              aria-label="Close card details"
              onClick={() => { dialogRef.current?.close(); setSelectedCard(null); }}
            >
              ×
            </button>
            <div className="dialog-content">
            <div className="dialog-art">
              {selectedCard.art && <img src={selectedCard.art} alt={selectedCard.name} onError={(event) => {
                event.currentTarget.hidden = true;
                event.currentTarget.nextElementSibling?.removeAttribute("hidden");
              }} />}
              <span className="card-placeholder" hidden={!!selectedCard.art}>{selectedCard.name}</span>
            </div>
            <div>
              <div className="eyebrow">LOCAL OMEGA TEXT · NOT A RULING</div>
              <h2>{selectedCard.name}</h2>
              <p className="muted">
                {selectedCard.id} · {selectedCard.card_type} ·{" "}
                {selectedCard.attribute}{" "}
                {cardStat(selectedCard, true) && `· ${cardStat(selectedCard, true)}`}
              </p>
              <p className="card-effect">
                {selectedCard.text ||
                  "Card text unavailable. Unknown passcode preserved; no card identity guessed."}
              </p>
              <p className="note">
                Check current official TCG text, card availability and the
                Forbidden & Limited list before tournament use.
              </p>
            </div>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
