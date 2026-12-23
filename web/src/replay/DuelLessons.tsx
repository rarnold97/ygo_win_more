import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { Card } from "../generated/content";
import type { ReplayBundle, ReplayDefinition } from "../generated/replay";
import { StudyCard } from "../StudyCard";
import { guideHref } from "../navigation";
import {
  DuelHttpError,
  request,
  type Command,
  type Lesson,
  type Lessons,
  type PublicCard,
  type View,
} from "./duel";

type Props = {
  comboId?: string;
  guideId?: string;
  bundle?: ReplayBundle;
  cards?: Card[];
  onGuide?: (guideId: string, comboId: string) => void;
};
type Action =
  | Omit<Extract<Command, { action: "confirm" }>, "sessionId" | "revision">
  | Omit<Extract<Command, { action: "seek" }>, "sessionId" | "revision">
  | { action: "next" | "restart" | "continue" };
const supported = [
  "chain",
  "idle",
  "zone",
  "position",
  "select_card",
  "select_unselect",
  "yes_no",
];
const locations: Record<number, string> = {
  1: "Deck",
  2: "Hand",
  4: "Monster zone",
  8: "Spell/Trap zone",
  16: "Graveyard",
  32: "Banished",
  64: "Extra Deck",
  128: "Overlay",
};

export function DuelLessons(props: Props) {
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setGeneration((value) => value + 1);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  return <DuelLessonsInstance key={generation} {...props} />;
}

function DuelLessonsInstance({
  comboId,
  guideId,
  bundle,
  cards = [],
  onGuide,
}: Props) {
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [source, setSource] = useState<Lessons["source"]>(undefined);
  const [provider, setProvider] = useState<Lessons["provider"]>(undefined);
  const [refresh, setRefresh] = useState(0);
  const [indexError, setIndexError] = useState(false);
  const [sourceStale, setSourceStale] = useState(false);
  const [loadedBundle, setLoadedBundle] = useState<ReplayBundle>({
    replays: [],
  });
  const [current, setCurrent] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState<{ lessonId: string; mode: "watch" | "practice" } | null>(null);
  const [startError, setStartError] = useState<{ lessonId: string; message: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [openingCard, setOpeningCard] = useState<PublicCard | null>(null);
  const openingTrigger = useRef<HTMLButtonElement | null>(null);
  const openingClose = useRef<HTMLButtonElement | null>(null);
  const boardInspectionRevision = useRef<number | null>(null);
  const promptInspection = useRef(false);
  const startingInspection = useRef(false);
  const closeSessionRef = useRef<HTMLButtonElement | null>(null);
  const inspectCard = (card: PublicCard, trigger: HTMLButtonElement, boardRevision: number | null = null, fromPrompt = false) => {
    setPlaying(false);
    openingTrigger.current = trigger;
    boardInspectionRevision.current = boardRevision;
    promptInspection.current = fromPrompt;
    startingInspection.current = boardRevision === null && !fromPrompt;
    setOpeningCard(card);
  };
  useEffect(() => {
    if (openingCard) openingClose.current?.focus();
  }, [openingCard]);

  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const session = useRef<View | null>(null);
  const pending = useRef(false);
  const active = useRef(true);
  const promptRef = useRef<HTMLHeadingElement>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const focusWatch = useRef<string | null>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const focusRetry = useRef(false);

  useEffect(() => {
    if (!busy && focusRetry.current && retryRef.current) {
      focusRetry.current = false;
      retryRef.current.focus();
    }
  }, [busy, error]);

  useEffect(() => {
    const controller = new AbortController();
    setLessons(null);
    setOffline(false);
    setIndexError(false);
    request<Lessons>("lessons", controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setLessons(result?.lessons ?? null);
          setSource(result?.source);
          setProvider(result?.provider);
          setSourceStale(false);
          setOffline(!result);
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setLessons(null);
          setSource(undefined);
          setProvider(undefined);
          setOffline(!(reason instanceof DuelHttpError));
          setIndexError(reason instanceof DuelHttpError);
        }
      });
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => {
    if (bundle) return;
    const controller = new AbortController();
    fetch("/generated/replays.json", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error("Static replays unavailable");
        return r.json();
      })
      .then((value: unknown) => {
        if (
          !controller.signal.aborted &&
          typeof value === "object" &&
          value !== null &&
          "replays" in value &&
          Array.isArray(value.replays)
        )
          setLoadedBundle(value as ReplayBundle);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [bundle]);
  useEffect(() => {
    active.current = true;
    const leave = () => {
      active.current = false;
      if (session.current) {
        const old = session.current;
        session.current = null;
        void request("command", new AbortController().signal, {
          action: "close",
          sessionId: old.sessionId,
          revision: old.revision,
        }).catch(() => {});
      }
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  useEffect(() => {
    setSelected([]);
    if (startingInspection.current) return;
    setOpeningCard(null);
    if (current?.prompt) {
      boardInspectionRevision.current = null;
      promptRef.current?.focus();
    } else if (current && promptInspection.current) {
      closeSessionRef.current?.focus();
    }
    promptInspection.current = false;
  }, [current?.prompt?.id]);

  useEffect(() => {
    if (boardInspectionRevision.current !== null && current && boardInspectionRevision.current !== current.revision) {
      boardInspectionRevision.current = null;
      setOpeningCard(null);
      if (openingTrigger.current?.isConnected) openingTrigger.current.focus();
      else closeSessionRef.current?.focus();
    }
  }, [current?.revision, current?.sessionId]);

  useEffect(() => {
    if (!busy && current && focusWatch.current === current.sessionId && playRef.current) {
      focusWatch.current = null;
      if (!openingCard) {
        playRef.current.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
        playRef.current.focus({ preventScroll: true });
      }
    }
  }, [current?.sessionId, busy]);

  async function start(lessonId: string, mode: "watch" | "practice") {
    if (pending.current || session.current || sourceStale || !lessons?.some((item) => item.id === lessonId && (item.availability ?? "ready") === "ready") || (source !== undefined && source !== "ready")) return;
    pending.current = true;
    setBusy(true);
    setStarting({ lessonId, mode });
    setStartError(null);
    setError("");
    setUncertain(false);
    try {
      const result = await request<View>(
        "sessions",
        new AbortController().signal,
        { lessonId, mode },
      );
      if (!result) throw new Error("The companion returned no session.");
      session.current = result;
      if (active.current) {
        if (mode === "watch") focusWatch.current = result.sessionId;
        setCurrent(result);
      }
    } catch (reason) {
      if (active.current) {
        if (reason instanceof DuelHttpError && ((reason.status === 503 && reason.code === "source_unavailable") || (reason.status === 409 && reason.code === "lesson_incompatible") || (reason.status === 409 && reason.code === "source_changed"))) {
          if (startingInspection.current) {
            startingInspection.current = false;
            setOpeningCard(null);
            focusRetry.current = true;
          }
          if (reason.code !== "lesson_incompatible") setSourceStale(true);
          setLessons((items) => items?.map((item) => item.id === lessonId ? { ...item, availability: "incompatible" } : item) ?? null);
          setStartError({ lessonId, message: "The source or recording changed. Retry the availability check." });
        } else setStartError({ lessonId, message: "Could not start a session. Check the companion and try again." });
      }
    } finally {
      pending.current = false;
      if (active.current) { setBusy(false); setStarting(null); }
      else if (session.current) {
        const old = session.current;
        session.current = null;
        void request("command", new AbortController().signal, {
          action: "close",
          sessionId: old.sessionId,
          revision: old.revision,
        }).catch(() => {});
      }
    }
  }
  async function send(action: Action) {
    const old = session.current;
    if (!old || pending.current || uncertain) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await request<View>(
        "command",
        new AbortController().signal,
        { ...action, sessionId: old.sessionId, revision: old.revision },
      );
      if (
        !result ||
        result.sessionId !== old.sessionId ||
        result.revision <= old.revision
      )
        throw new Error("Invalid session response.");
      if (active.current) {
        session.current = result;
        if (result.mode === "watch" && result.state !== "watch")
          setPlaying(false);
        setCurrent(result);
      }
    } catch (reason) {
      if (active.current) {
        setPlaying(false);
        if (reason instanceof DuelHttpError && reason.status === 409 && reason.code === "source_changed") {
          session.current = null;
          focusRetry.current = true;
          boardInspectionRevision.current = null;
          promptInspection.current = false;
          startingInspection.current = false;
          setOpeningCard(null);
          setSourceStale(true);
          setCurrent(null);
          setSelected([]);
          setLessons((items) => items?.map((item) => item.id === old.lessonId ? { ...item, availability: "incompatible" } : item) ?? null);
          setError("The source changed and the session was discarded. Retry the availability check.");
        } else if (reason instanceof DuelHttpError && reason.status === 422 && reason.code === "illegal")
          setError("That choice is not legal. Choose again.");
        else {
          setUncertain(true);
          setError(
            "The command outcome is unknown. Close this session and start again; it will not be retried.",
          );
        }
      }
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
      else if (session.current) {
        const last = session.current;
        session.current = null;
        void request("command", new AbortController().signal, {
          action: "close",
          sessionId: last.sessionId,
          revision: last.revision,
        }).catch(() => {});
      }
    }
  }
  async function close() {
    const old = session.current;
    if (!old || pending.current) return;
    pending.current = true;
    session.current = null;
    setBusy(true);
    setPlaying(false);
    try {
      await request("command", new AbortController().signal, {
        action: "close",
        sessionId: old.sessionId,
        revision: old.revision,
      });
    } catch {
      if (active.current)
        setError(
          "Could not confirm session closure; it will expire on the companion.",
        );
    } finally {
      session.current = null;
      pending.current = false;
      if (active.current) {
        setCurrent(null);
        setBusy(false);
        setSelected([]);
        boardInspectionRevision.current = null;
        promptInspection.current = false;
        if (!startingInspection.current) setOpeningCard(null);
        setUncertain(false);
      }
    }
  }
  useEffect(() => {
    if (
      !playing ||
      !current ||
      busy ||
      uncertain ||
      current.state !== "watch" ||
      current.step >= current.total
    )
      return;
    const timer = window.setTimeout(() => {
      void send({ action: "next" });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [playing, current, busy, uncertain]);

  const openGuide = (event: MouseEvent<HTMLAnchorElement>, replay: ReplayDefinition) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    onGuide?.(replay.guide_id, replay.combo_id);
  };

  const replays = (bundle ?? loadedBundle).replays ?? [];
  const matchingReplay = (item: Lesson): ReplayDefinition | undefined => {
    if (item.comboId !== null || item.guideId !== null)
      return replays.find(
        (r) =>
          (item.comboId === null || r.combo_id === item.comboId) &&
          (item.guideId === null || r.guide_id === item.guideId) &&
          (!comboId || r.combo_id === comboId) &&
          (!guideId || r.guide_id === guideId),
      );
    return replays.find((r) =>
      item.sources.includes(`data/replays/${r.guide_id}--${r.combo_id}.json`) &&
      (!comboId || r.combo_id === comboId) && (!guideId || r.guide_id === guideId),
    );
  };
  const filtered = lessons?.filter((item) => {
    if (!comboId && !guideId) return true;
    if ((comboId && item.comboId !== null && item.comboId !== comboId) ||
        (guideId && item.guideId !== null && item.guideId !== guideId)) return false;
    const replay = matchingReplay(item);
    return (!comboId || (item.comboId ?? replay?.combo_id) === comboId) &&
      (!guideId || (item.guideId ?? replay?.guide_id) === guideId);
  });
  const staticReplays = replays.filter(
    (r) =>
      (!comboId || r.combo_id === comboId) &&
      (!guideId || r.guide_id === guideId),
  );
  if (
    comboId &&
    staticReplays.length === 0 &&
    (!filtered || filtered.length === 0)
  )
    return null;
  const prompt = current?.prompt;
  const supportedPrompt = prompt && supported.includes(prompt.kind);
  return (
    <section aria-label="Duel lessons" className={`duel-lessons${comboId ? "" : " duel-lessons--standalone"}`}>
      <h2>{comboId ? "Related duel lessons" : "Duel lessons"}</h2>
      {offline && (
        <div role="status">
          <p>
            Start the companion for engine-backed Watch and Practice.
          </p>
          <p>
            From the repository root, run{" "}
            <code>uv run python -m yugioh_tools.duel</code>, then open{" "}
            <a href="http://127.0.0.1:8765">http://127.0.0.1:8765</a>.
          </p>

        </div>
      )}
      {indexError && <p role="status">The companion could not enumerate lessons. Retry the availability check.</p>}
      {provider && <p>Card source: {provider}</p>}
      {source && source !== "ready" && <p role="status">{source === "missing" ? "Check the configured files." : source === "unreadable" ? "Check for supported readable data." : source === "busy" ? "The card source is busy; wait and Retry." : "Validate data and setup."}</p>}
      {(offline || indexError || (source !== undefined && source !== "ready") || startError || error.includes("source changed")) && <button ref={retryRef} disabled={busy} onClick={() => { setStartError(null); setError(""); setRefresh((value) => value + 1); }}>Retry</button>}
      {!offline && !indexError && !lessons && (
        <p role="status">Checking the local companion…</p>
      )}
      {filtered?.map((item) => (
        <article className="duel-lesson" key={item.id}>
          <h3>{item.title}</h3>
          <p>{item.objective}</p>
          <p>{item.scope}</p>
          <p>{item.training}</p>
          {item.context && <p>{item.context.format} · {item.context.date} · {item.context.banlist} · Current legality not verified</p>}
          {item.availability === "incompatible" && <p>Recording incompatible; explicit revalidation is required.</p>}
          {item.hand.length > 0 && <><h4>Starting cards</h4><ul className="duel-opening">{item.hand.map((c, i) => <li key={`${c.id}-${i}`}><button aria-label={`Inspect ${c.name}`} onClick={(event) => inspectCard(c, event.currentTarget)}><span aria-hidden="true"><StudyCard variant="tile" card={{ ...cards.find((card) => card.id === c.id), id: c.id, name: c.name, text: c.text }} /></span></button></li>)}</ul></>}
          <h4>Sources</h4>
          <ul>
            {item.sources.map((source) => (
              <li key={source}>{source}</li>
            ))}
          </ul>
          {starting?.lessonId === item.id && <p role="status" aria-live="polite">Starting {starting.mode === "watch" ? "Watch" : "Practice"}…</p>}
          {startError?.lessonId === item.id && <p role="alert">{startError.message}</p>}
          <div className="duel-actions">{matchingReplay(item) && (
            <a
              href={guideHref(matchingReplay(item)!.guide_id, "combos")}
              onClick={(event) => {
                const replay = matchingReplay(item);
                if (replay) openGuide(event, replay);
              }}
            >
              <span aria-hidden="true">↗</span> Open guide
            </a>
          )}<button
            disabled={busy || !!current || sourceStale || (item.availability ?? "ready") !== "ready" || (source !== undefined && source !== "ready")}
            onClick={() => void start(item.id, "watch")}
          >
            <span aria-hidden="true">▶</span> Watch
          </button>{" "}
          <button
            disabled={busy || !!current || sourceStale || (item.availability ?? "ready") !== "ready" || (source !== undefined && source !== "ready")}
            onClick={() => void start(item.id, "practice")}
          >
            <span aria-hidden="true">✦</span> Practice
          </button></div>
        </article>
      ))}
      {lessons && filtered?.length === 0 && <p>No lessons match this guide.</p>}
      {openingCard && <div className="duel-opening-backdrop"><section role="dialog" aria-modal="true" aria-label={openingCard.name} className="duel-opening-dialog" onKeyDown={(event) => { if (event.key === "Escape") { boardInspectionRevision.current = null; promptInspection.current = false; startingInspection.current = false; setOpeningCard(null); openingTrigger.current?.focus(); } else if (event.key === "Tab") { event.preventDefault(); openingClose.current?.focus(); } }}><button ref={openingClose} aria-label="Close card details" onClick={() => { boardInspectionRevision.current = null; promptInspection.current = false; startingInspection.current = false; setOpeningCard(null); openingTrigger.current?.focus(); }}>×</button><StudyCard variant="preview" details={false} headingLevel={3} card={{ ...cards.find((card) => card.id === openingCard.id), id: openingCard.id, name: openingCard.name, text: openingCard.text }} /><p className="duel-card-text">{openingCard.text}</p></section></div>}
      {error && <p role="alert">{error}</p>}
      {current && (
        <section className="duel-player" aria-label="Duel player">
          <div className="duel-toolbar">
            {current.mode === "watch" && (
              <>
                <button
                  ref={playRef}
                  disabled={
                    !playing &&
                    (busy ||
                      uncertain ||
                      current.state !== "watch" ||
                      current.step >= current.total)
                  }
                  onClick={() => setPlaying(!playing)}
                >
                  {playing ? "Pause" : "Play"}
                </button>
                <button
                  disabled={
                    busy ||
                    uncertain ||
                    current.state !== "watch" ||
                    current.step >= current.total
                  }
                  onClick={() => {
                    setPlaying(false);
                    void send({ action: "next" });
                  }}
                >
                  Step
                </button>
                <label>
                  Seek{" "}
                  <input
                    type="range"
                    min={0}
                    max={current.total}
                    value={current.step}
                    disabled={busy || uncertain}
                    onChange={(e) => {
                      setPlaying(false);
                      void send({
                        action: "seek",
                        step: Number(e.target.value),
                      });
                    }}
                  />
                </label>
              </>
            )}
            <button
              disabled={busy || uncertain}
              onClick={() => {
                setPlaying(false);
                void send({ action: "restart" });
              }}
            >
              Restart
            </button>
            <button ref={closeSessionRef} disabled={busy} onClick={() => void close()}>
              Close session
            </button>
          </div>
          <p role="status" aria-live="polite">
            {current.state === "free" ? "Free play. " : ""}
            {current.message} Step {current.step} of {current.total}.
          </p>
          {current.state === "deviation" && (
            <button
              disabled={busy || uncertain}
              onClick={() => void send({ action: "continue" })}
            >
              Continue from here
            </button>
          )}
          <div className="duel-layout">
            <div className="duel-board">
              {[1, 0].map((side) => (
                <section
                  key={side}
                  aria-label={
                    side === 0
                      ? "Player field and hand"
                      : "Opponent field and hand"
                  }
                >
                  <h3>{side === 0 ? "Player" : "Opponent"}</h3>
                  <div className="duel-zones">
                    {current.board.zones
                      .filter((z) => z.side === side)
                      .map((zone, i) => (
                        <div
                          className="duel-zone"
                          key={`${zone.location}-${zone.slot}-${i}`}
                        >
                          <strong>
                            {locations[zone.location] ??
                              `Location ${zone.location}`}
                            {zone.slot !== null ? ` ${zone.slot + 1}` : ""} ·{" "}
                            {zone.count}
                          </strong>
                          {zone.cards.map((card, n) => (
                            <button
                              key={`${card.id}-${n}`}
                              aria-label={`Inspect ${card.name}${(zone.location === 4 || zone.location === 8) && zone.slot !== null && current.board.zones.flatMap((z) => z.cards).filter((c) => c.name === card.name).length > 1 ? ` — ${side === 0 ? "Player" : "Opponent"} ${locations[zone.location]} ${zone.slot + 1}` : ""}`}
                              onClick={(event) => inspectCard(card, event.currentTarget, current.revision)}
                            >
                              <span aria-hidden="true"><StudyCard variant="tile" card={{ ...cards.find((c) => c.id === card.id), id: card.id, name: card.name, text: card.text }} /></span>
                              {(zone.location === 4 || zone.location === 8) &&
                              zone.slot !== null &&
                              current.board.zones
                                .flatMap((z) => z.cards)
                                .filter((c) => c.name === card.name).length > 1
                                ? ` — ${side === 0 ? "Player" : "Opponent"} ${locations[zone.location]} ${zone.slot + 1}`
                                : ""}
                            </button>
                          ))}
                        </div>
                      ))}
                  </div>
                </section>
              ))}
            </div>
            <aside className="duel-inspector" aria-label="Chain and history">
              <h4>Chain</h4>
              <ol>
                {current.chain.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ol>
              <h4>History</h4>
              <ol>
                {current.history.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ol>
            </aside>
          </div>
          {prompt && (
            <section className="duel-prompt" aria-label="Current prompt">
              <h3 ref={promptRef} tabIndex={-1}>
                {prompt.label}
              </h3>
              {!supportedPrompt ? (
                <p role="alert">
                  Unsupported prompt; restart or close the session.
                </p>
              ) : (
                <>
                  <div className="duel-choices">
                    {prompt.options.map((option) => (
                      <div key={option.token}>
                        <button
                          aria-pressed={selected.includes(option.token)}
                          disabled={busy || uncertain}
                          onClick={() =>
                            setSelected((prev) =>
                              prev.includes(option.token)
                                ? prev.filter((token) => token !== option.token)
                                : prompt.constraints.max === 1
                                  ? [option.token]
                                  : prev.length < prompt.constraints.max
                                    ? [...prev, option.token]
                                    : prev,
                            )
                          }
                        >
                          {option.label}
                        </button>
                        {option.card && (
                          <button onClick={(event) => { if (option.card) inspectCard(option.card, event.currentTarget, null, true); }}>
                            Inspect{" "}
                            {prompt.options.filter(
                              (item) => item.card?.name === option.card?.name,
                            ).length > 1
                              ? option.label
                              : option.card.name}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <button
                    disabled={
                      busy ||
                      uncertain ||
                      selected.length < prompt.constraints.min ||
                      selected.length > prompt.constraints.max
                    }
                    onClick={() =>
                      void send({
                        action: "confirm",
                        promptId: prompt.id,
                        picks: selected,
                      })
                    }
                  >
                    Confirm
                  </button>
                </>
              )}
            </section>
          )}
        </section>
      )}
      {offline && !comboId && staticReplays.length > 0 && (
        <section aria-label="Available guide links">
          <h3>Available guides</h3>
          <ul>{staticReplays.map((replay) => (
            <li key={replay.id}>
              {replay.title}{" — "}
              <a href={guideHref(replay.guide_id, "combos")} onClick={(event) => openGuide(event, replay)}>
                Open guide
              </a>
            </li>
          ))}</ul>
        </section>
      )}
    </section>
  );
}
