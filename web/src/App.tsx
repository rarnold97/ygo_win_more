import { LessonLibrary } from "./lessons/Library";
import { Designer, type DesignerSession, type LessonCatalog } from "./lessons/Designer";
import { Library } from "./duelingbook/Library";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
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
import { StudyCard } from "./StudyCard";
import { DuelLessons } from "./replay/DuelLessons";
import { ComboView } from "./ComboView";
import { Variants } from './Variants';
import type { StudyBundle } from './generated/study';
import { DeckView } from "./DeckView";
import { cardStat, Glossary } from "./Glossary.tsx";
import { matchCombos } from "./matching";
import { guideHref, guideNav, parseRoute } from './navigation';
import { guideScope } from './guideScope';
import { PlaybookLibrary } from './PlaybookLibrary';
import { MetaGuide, focusMeta, publicLink } from "./MetaGuide";
import type {MetaIndex} from './generated/metaIndex';
import {editionPattern,metaHref} from './navigation';
const Calculator = lazy(() => import("./calculator/Calculator"));
const builtInSections = ['overview','engines','combos','decklists','sources'];
export default function App() {
  const designerSession = useRef<DesignerSession | null>(null);
  const traversing = useRef(false);
  const forwardNavigation = useRef(false);
  const [hash, setHash] = useState(() => window.location.hash);
  const [lessonTarget, setLessonTarget] = useState<{ guideId: string; comboId: string } | null>(null);
  const [data, setData] = useState<Dataset | null>(null);
  const [lessonCatalog, setLessonCatalog] = useState<LessonCatalog | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/generated/lessons/catalog.json', { signal: controller.signal }).then(r => {
      if (!r.ok) throw Error('Catalog unavailable');
      return r.json();
    }).then((value: LessonCatalog) => {
      if (value.format !== 'ygolesson-catalog' || value.version !== 1 || typeof value.locale !== 'string' || typeof value.revision !== 'string' || !Array.isArray(value.cards) || !value.cards.every(c => Number.isSafeInteger(c.passcode) && c.passcode > 0 && typeof c.name === 'string' && typeof c.text === 'string' && c.availability === 'unknown')) throw Error('Invalid catalog');
      setLessonCatalog(value);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  const [replayBundle, setReplayBundle] = useState<ReplayBundle>({ replays: [] });
  const [bundle, setBundle] = useState<StudyBundle>({});
  const [findings, setFindings] = useState<Finding[]>([]);
  const [loadError, setLoadError] = useState("");
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCard = useCallback((card: Card) => setSelectedCard(card), []);
  function saveDeparture() {
    forwardNavigation.current = true;
    history.replaceState({ ...history.state, guideScrollY: window.scrollY }, "");
  }
  const [index, setIndex] = useState<MetaIndex | null | undefined>();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/generated/meta/index.json", { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const value: MetaIndex = await r.json();
        if (
          !Array.isArray(value.editions) ||
          !value.editions.every(
            (e) =>
              e &&
              typeof e.id === "string" &&
              editionPattern.test(e.id) &&
              [
                e.effective,
                e.cutoff,
                e.published_at,
                e.changes,
                e.digest,
              ].every((v) => typeof v === "string") &&
              e.id === `${e.effective}--${e.cutoff}--r${e.revision}` &&
              Number.isSafeInteger(e.revision) &&
              ["release", "correction", "backfill"].includes(e.kind),
          ) ||
          (value.stale !== undefined && typeof value.stale !== "boolean") ||
          (value.current_id != null &&
            !value.editions.some((e) => e.id === value.current_id)) ||
          new Set(value.editions.map((e) => e.id)).size !==
            value.editions.length
        )
          throw Error();
        setIndex(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setIndex(null);
      });
    return () => controller.abort();
  }, []);
  const route = parseRoute(hash);
  const ownerHash = route.kind === 'guide' ? hash : history.state?.studyOwner;
  const owner = parseRoute(ownerHash ?? '');
  const pendingOwner = useRef<string | undefined>(undefined);
  useEffect(() => {
    const syncHash = () => {
      if (forwardNavigation.current && pendingOwner.current) {
        history.replaceState({ ...history.state, studyOwner: pendingOwner.current }, '');
      }
      pendingOwner.current = undefined;
      setSelectedCard(null);
      setHash(window.location.hash);
      forwardNavigation.current = false;
    };
    const onPopState = () => { traversing.current = !forwardNavigation.current; };
    window.addEventListener("hashchange", syncHash);
    window.addEventListener("popstate", onPopState);
    return () => { window.removeEventListener("hashchange", syncHash); window.removeEventListener("popstate", onPopState); };
  }, []);
  useEffect(() => {
    if (!data || hash.startsWith("#meta/")) return;
    const target = parseRoute(hash);
    if (hash === "#glossary") {
      document.getElementById("glossary-title")?.scrollIntoView({ behavior: "instant", block: "start" });
    } else if (traversing.current && typeof history.state?.guideScrollY === "number") {
      window.scrollTo({ top: history.state.guideScrollY, behavior: "instant" });
    } else if (target.kind === "guide") {
      document.getElementById(target.section)?.scrollIntoView({ behavior: "instant", block: "start" });
    } else if (target.kind === "library" || target.kind === "calculator" || target.kind === "missing") {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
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
      fetch('/generated/study.json').then(r => {
        if (!r.ok) throw Error('Study data missing; rebuild the guide.');
        return r.json();
      }),
    ])
      .then(([content, report, projection]) => {
        setBundle(projection);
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
  const latest = index?.editions?.find((e) => e.id === index.current_id);
  const metaEntry = (
    <section aria-label="Meta counter guide">
      <a href={metaHref("current")}>Meta</a>
      <p>
        TCG Advanced ·{" "}
        {latest
          ? (index?.stale ? "Outdated · " : "") + "Evidence cutoff " + latest.cutoff
          : index === undefined
            ? "Loading editions…"
            : "Current edition unavailable"}
      </p>
    </section>
  );
  if (
    route.kind === "meta" ||
    (route.kind === "missing" && hash.startsWith("#meta/"))
  )
    return (
      <main className="meta-guide">
        <a href="#library">Back to library</a>
        {route.kind !== "meta" ? (
          <p key={hash} ref={focusMeta} tabIndex={-1} role="alert">
            Invalid meta link.
          </p>
        ) : index ? (
          <MetaGuide
            key={hash}
            index={index}
            editionId={route.editionId}
            matchupId={route.matchupId}
          />
        ) : (
          <p
            key={hash}
            ref={index === null ? focusMeta : undefined}
            tabIndex={-1}
            role={index === null ? "alert" : "status"}
          >
            {index === null ? "Meta index unavailable." : "Loading editions…"}
          </p>
        )}
      </main>
    );
  if (loadError)
    return (
      <main className="load-error">
        <h1>Guide unavailable</h1>{metaEntry}
        <p role="alert">{loadError}</p>
      </main>
    );
  if (!data)
    return (
      <main className="load-error">
        <p>Opening your field guide…</p>{metaEntry}
      </main>
    );
  if (route.kind === "calculator") return (
    <Suspense fallback={<p role="status">Opening calculator…</p>}>
      <Calculator decks={data.decks ?? []} guides={data.guides ?? []} />
    </Suspense>
  );
  if (route.kind === "lesson-designer") return <main id="main-content"><Designer session={designerSession} dataset={data} catalog={lessonCatalog ?? {format: "ygolesson-catalog", version: 1, locale: "en", revision: "fallback", cards: (data.cards ?? []).map(card => ({passcode: card.id, name: card.name, text: card.text ?? "", availability: "unknown" as const}))}} /></main>;
  if (route.kind === "lesson-library") return <LessonLibrary />;
  const cards = data.cards ?? [],
    guides = data.guides ?? [];
  const guide = owner.kind === 'guide' ? guides.find(g => g.id === owner.id) : undefined;
  const variant = owner.kind === 'guide' ? owner.variantId : undefined;
  const study = guide && variant ? { ...guide, combos: guide.combos?.filter(c => !c.variant_ids?.length || c.variant_ids.includes(variant)) } : guide;
  const scope = study && guideScope(data, study, findings, variant);
  const advice = bundle.advice?.filter(a => guide?.advice_ids?.includes(a.id) &&
    (!variant || ((!a.player_variant_id || a.player_variant_id === variant) &&
      (a.opponent_id !== guide.id || !a.opponent_variant_id || a.opponent_variant_id === variant))));
  const citations = new Set([
    ...(advice ?? []).flatMap(a => [...a.citations, ...(a.review?.citations ?? [])]),
    ...(scope?.decks ?? []).flatMap(d => bundle.classifications?.[d.id!]?.override?.citations ?? []),
  ]);
  const sources = [...(scope?.sources ?? []), ...(data.sources ?? []).filter(s => citations.has(s.id) && !scope?.sources.includes(s))];
  const sections = new Set([...builtInSections, ...(guide?.sections ?? []).map(s => s.id), ...sources.map(s => 'source-'+s.id)]);
  if (guide?.variants?.length) sections.add('variants');
  const validGuide = route.kind === 'guide' && guide && sections.has(route.section) &&
    (!route.variantId || guide.variants?.some(v => v.id === route.variantId));
  const globalTool = route.kind === 'glossary' || route.kind === 'duelingbook' || route.kind === 'lessons';
  const replayUrl = new URL(window.location.href);
  replayUrl.hash = "duelingbook";
  replayUrl.searchParams.delete("demo");
  const replayHome = replayUrl.href;
  replayUrl.searchParams.set("demo", "toon");
  const replayDemo = replayUrl.href;
  return (
    <div className="app-shell" onClickCapture={event => {
      const link = (event.target as Element).closest('a');
      if (!link || !link.hash || link.origin !== location.origin || link.pathname !== location.pathname || link.search !== location.search || link.classList.contains('skip-link') || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (link.hash !== location.hash) {
        if (link.hash === '#glossary' || link.hash === '#duelingbook' || link.hash === '#lessons') pendingOwner.current = validGuide || globalTool ? ownerHash : undefined;
        saveDeparture();
      } else if (route.kind === 'guide') {
        event.preventDefault();
        document.getElementById(route.section)?.scrollIntoView({ behavior: 'instant' });
      }
    }}>
      <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById("main-content")?.focus(); }}>
        Skip to content
      </a>
      <aside className="sidebar">
        <a className="brand" href="#library" aria-label="Playbook library">
          <span className="brand-mark">↗</span>
          <span>
            THE
            <br />
            FIELD GUIDE
          </span>
        </a>
        <div className="sidebar-label">COMPETITIVE STUDY / 001</div>
        <nav aria-label="Guide sections">
          {guide && (validGuide || globalTool) && guideNav.filter(([id]) => sections.has(id)).map(([id, label], i) => (
            <a href={guideHref(guide.id,id,variant)} key={id}>
              <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              {label}
            </a>
          ))}
          {!!guide?.variants?.length && (validGuide || globalTool) && <a href={guideHref(guide.id,'variants',variant)}>Variants</a>}
          <a href={replayHome}><span aria-hidden="true">↗</span>Toon replays</a>
          <a href="#lessons"><span aria-hidden="true">↗</span>Duel lessons</a>
          <a href="#lesson-library"><span aria-hidden="true">↗</span>Lesson library</a>
          <a href="#lesson-designer"><span aria-hidden="true">↗</span>Lesson designer</a>
          <a href="#glossary"><span aria-hidden="true">↗</span>Card Glossary</a>
        </nav>
        <div className="sidebar-bottom">
          <span className="status-dot" /> TCG ADVANCED ONLY
          <br />
          <small>
            Playbook library
            <br />
            Source-linked. Practice-focused.
          </small>
        </div>
      </aside>
      <main id="main-content" tabIndex={-1}>
        {route.kind === 'library' && <PlaybookLibrary metaEntry={metaEntry} guides={guides} cards={cards}/>}
        {!globalTool && !validGuide && route.kind !== 'library' && <section><h1>Playbook page not found</h1><a href="#library">Back to library</a></section>}
        {study && scope && (validGuide || globalTool) && <div hidden={globalTool}><GuidePage key={JSON.stringify([study.id,variant])} guide={study} {...scope} sources={sources} bundle={{...bundle, advice}} {...{data, cards, onCard, replayBundle, variant, saveDeparture}} visible={!globalTool} lessonTarget={lessonTarget && hash === guideHref(lessonTarget.guideId, "combos") ? lessonTarget : null} consumeLessonTarget={() => setLessonTarget(null)}/></div>}
        {route.kind === "lessons" && <DuelLessons bundle={replayBundle} cards={cards} onGuide={(guideId, comboId) => setLessonTarget({ guideId, comboId })} />}
        {hash === "#duelingbook" && <Library cards={cards} onCard={onCard} homeHref={replayHome} demoHref={replayDemo} />}
        {hash === "#glossary" && <Glossary cards={cards} decks={data.decks ?? []} onCard={onCard} />}
      </main>
      {selectedCard && (
        <dialog
          ref={dialogRef}
          onCancel={(event) => { event.preventDefault(); dialogRef.current?.close(); setSelectedCard(null); }}
          className="card-dialog"
          id="card-details"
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
              <StudyCard card={selectedCard} variant="preview" details={false} headingLevel={2} />
            </div>
            <div>
              <div className="eyebrow">LOCAL OMEGA TEXT · NOT A RULING</div>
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

function GuidePage({guide, bundle, data, cards, decks, tournamentCount, sources, findings, onCard, replayBundle, variant, saveDeparture, visible, lessonTarget, consumeLessonTarget}: {
  bundle: StudyBundle; decks: Deck[]; tournamentCount: number; guide: Guide; data: Dataset; cards: Card[]; sources: Source[]; findings: Finding[];
  onCard: (card: Card) => void; replayBundle: ReplayBundle; variant?: string; saveDeparture: () => void; visible: boolean; lessonTarget: { guideId: string; comboId: string } | null; consumeLessonTarget: () => void;
}) {
  const href = (section: string) => guideHref(guide.id, section, variant);
  const [comboId, setComboId] = useState("");
  const [mode, setMode] = useState<"current" | "historical">("historical");
  const [search, setSearch] = useState("");
  const [cardSearch, setCardSearch] = useState("");
  const [hand, setHand] = useState<number[]>([]);
  const [selection, setSelection] = useState<Deck>();
  const deck = selection ?? decks[0] ?? null;
  const [direction, setDirection] = useState("all");
  useEffect(() => {
    if (!visible || lessonTarget?.guideId !== guide.id) return;
    setComboId(lessonTarget.comboId);
    setMode("historical");
    setSearch("");
    setCardSearch("");
    setDirection("all");
    setHand([]);
    setSelection(undefined);
    consumeLessonTarget();
  }, [visible, guide.id, lessonTarget, consumeLessonTarget]);
  const postBanlist = Boolean(guide.sections?.some((s) => s.id === "post-banlist"));
  const currentOnly = postBanlist || !!guide.variants?.length;
  const activeMode = currentOnly ? "current" : mode;
  const matches = matchCombos(hand, deck, guide, activeMode, cards, variant);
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
  return <>
        <div className="topline">
          <span>DECK ARCHIVE / {guide.title}</span>
          {(data.guides?.length ?? 0) > 1 && (
            <select
              aria-label="Select guide"
              value={guide.id}
              onChange={(e) => {
                saveDeparture();
                window.location.hash = guideHref(e.target.value,'overview');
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
            ↓ Combo workbook · All guides
          </a>
        </div>
        <section id="overview" className="hero">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="pill">FIELD GUIDE 001</span> TCG ADVANCED ·
              {currentOnly ? "POST-BANLIST STRATEGY" : "HISTORICAL STUDY"}
            </div>
            <h1>{guide.title}</h1>
            <p className="muted">
              {guide.as_of && <>Snapshot · <time dateTime={guide.as_of}>{guide.as_of}</time></>}
              {guide.banlist && <> · Banlist <time dateTime={guide.banlist}>{guide.banlist}</time></>}
            </p>
            <p className="hero-subtitle">
              Start with a plan.
              <br />
              <em>End with options.</em>
            </p>
            <p className="hero-description">{guide.intro}</p>
            <div className="hero-actions">
              <a className="primary" href={href("combos")}>
                Enter the combo lab <span>↗</span>
              </a>
              <a className="quiet-link" href={href("decklists")}>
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
                  {String(tournamentCount).padStart(2, "0")}
                </strong>
                <span>tournament lists</span>
              </div>
            </div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="hero-art-label">THE ENGINE IS A RELAY.</div>
            {background && <span className="hero-card back"><StudyCard card={background} variant="tile" /></span>}
            {portrait && <span className="hero-card front"><StudyCard card={portrait} variant="tile" /></span>}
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
            {sources.some(s=>s.id==='banlist') && <a href={href('source-banlist')}>Read the official restriction source →</a>}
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
        {!!guide.variants?.length && <Variants guide={guide} study={bundle} variantId={variant} cards={cards} decks={decks} sources={sources} />}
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
              ↓ XLSX · All guides
            </a>
          </div>
          <p>
            Authored routes, not a universal solver. Full lines and tactical
            bridge endpoints are labeled. Source-checked does not mean
            judge-certified.
          </p>
          {!currentOnly && <div className="segmented scope-switch">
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
              {guide.variants?.length && !variant ? "Browsing all routes. " : ""}Select copies to test authored requirements.{" "}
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
          {guide.variants?.length && !available.length ? (
            <div className="empty-state"><h3>No reviewed route for this variant.</h3>
              <a href={href('sources')}>Review the list sources and limits →</a>
            </div>
          ) : postBanlist && available.length === 0 ? (
            <div className="empty-state">
              <h3>No verified post-banlist combo routes yet.</h3>
              <p>See the <a href={href("post-banlist")}>dated strategy notes</a> for the updated lines and their limitations.</p>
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
                      {!hand.length && selectedMatch && selectedMatch.deckWarnings.length > 0 && (
                        <p className="route-warning">
                          {selectedMatch.deckWarnings.join('; ')}
                        </p>
                      )}
                      {Object.entries(combo.deck_requirements ?? {}).map(([zone, ids]) => ids.length > 0 && (
                        <p className="note" key={zone}>
                          Required {zone}: {[...new Set(ids)].map(id =>
                            (cards.find(c => c.id === id)?.name ?? id) + ' ×' + ids.filter(x => x === id).length
                          ).join(', ')}
                        </p>
                      ))}
                      {hand.length > 0 &&
                        selectedMatch &&
                        !selectedMatch.eligible && (
                          <p className="route-warning">
                            This selected route does not match the hand:{" "}
                            {selectedMatch.unmetRequirements.join("; ")}
                          </p>
                        )}
                      {findings.filter(f => f.guide_id === guide.id && f.record_id === combo.id).map((finding, i) => (
                        <p className="route-warning" key={i}>{finding.message}</p>
                      ))}

                      {visible && <DuelLessons key={`${guide.id}:${combo.id}`} comboId={combo.id} guideId={guide.id} bundle={replayBundle} cards={cards} />}
                      <ComboView guideId={guide.id} sectionHref={href}
                        key={`${guide.id}:${guide.version}:${combo.id}`}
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
        {(guide.sections ?? []).map(s => s.id).filter(id => !builtInSections.includes(id)).map(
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
                      <a key={id} href={href(`source-${id}`)}>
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
          <h2>{guide.variants?.length ? 'Compare reference lists' : 'Compare lists. Don’t confuse variants.'}</h2>
          <p>
            Published tournament evidence supplements the guide; it does not
            silently rewrite source teaching. TCG Advanced only, with known
            legality conflicts exposed.
          </p>
          <DeckView key={variant ?? ""} sectionHref={href}
            selected={deck}
            decks={decks}
            comparisonDecks={variant ? guideScope(data, guide, findings).decks : decks}
            showListUsage={!guide.variants?.length}
            cards={cards}
            sources={sources}
            findings={findings}
            evidenceNotes={guide.evidence_notes ?? []}
            onCard={onCard}
            onDeck={next => { setSelection(next); setHand([]); }}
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
              Combo workbook (.xlsx) · All guides ↓
            </a>
            <a href="/generated/csv/Steps.csv" download>
              Steps (.csv) · All guides ↓
            </a>
            <a href="/generated/content.json" download>
              Public guide (.json) ↓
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
                  {publicLink(s.url) ? (
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.url} ↗
                    </a>
                  ) : (
                    <span>Source ID: {s.id}</span>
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
  </>;
}
