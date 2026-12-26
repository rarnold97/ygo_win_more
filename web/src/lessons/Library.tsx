import { useEffect, useState } from "react";
import "./Library.css";

type Practice = { id: string; title: string; revision: number; objective: string; provenance: string; ready: boolean; reason: string; steps: string[] };

type Lesson = {
  id: string;
  revision: number;
  title: string;
  tags: string[];
  guide: string;
  variants: string[];
  requirements: number[];
  length: number;
  sha256: string;
  withdrawn: boolean;
  successor: string | null;
  missing: number[];
  unavailable?: boolean;
  reason?: string;
  starters?: string[];
  deck?: string;
  interactions?: string[];
};
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const positive = (v: unknown) => Number.isSafeInteger(v) && (v as number) > 0;
export function validateIndex(value: unknown): Lesson[] {
  if (!value || typeof value !== "object") throw Error("Invalid index");
  const x = value as Record<string, unknown>;
  if (
    x.format !== "ygolesson-index" ||
    x.version !== 1 ||
    !Array.isArray(x.lessons) ||
    x.lessons.length > 10000
  )
    throw Error("Invalid index");
  const bounded = (v: unknown) => typeof v === "string" && Array.from(v).length <= 2000;
  const keys = new Set<string>();
  for (const item of x.lessons) {
    if (!item || typeof item !== "object") throw Error("Invalid row");
    const r = item as Record<string, unknown>;
    const strings = (v: unknown) =>
      Array.isArray(v) &&
      v.length <= 512 &&
      v.every((s) => bounded(s));
    const ids = (v: unknown) =>
      Array.isArray(v) &&
      v.length <= 256 &&
      v.every((n) => positive(n) && n <= 4294967295);
    if (
      typeof r.id !== "string" ||
      r.id.length > 64 ||
      !slug.test(r.id) ||
      !positive(r.revision) ||
      !bounded(r.title) ||
      !bounded(r.guide) ||
      !strings(r.tags) ||
      !strings(r.variants) ||
      !ids(r.requirements) ||
      !ids(r.missing) ||
      !(r.missing as number[]).every((n) =>
        (r.requirements as number[]).includes(n),
      ) ||
      !(Number.isSafeInteger(r.length) && (r.length as number) >= 0) ||
      (r.length as number) > 1048576 ||
      (r.length === 0 && !r.unavailable && !r.withdrawn && !(r.missing as number[]).length) ||
      typeof r.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(r.sha256) ||
      (r.unavailable !== undefined && typeof r.unavailable !== "boolean") ||
      (r.reason !== undefined && !bounded(r.reason)) ||
      (r.starters !== undefined && !strings(r.starters)) ||
      (r.deck !== undefined && !bounded(r.deck)) ||
      (r.interactions !== undefined && !strings(r.interactions)) ||
      typeof r.withdrawn !== "boolean" ||
      !(
        r.successor === null ||
        (typeof r.successor === "string" &&
          r.successor.length <= 64 &&
          slug.test(r.successor))
      )
    )
      throw Error("Invalid row");
    const key = `${r.id}/${r.revision}`;
    if (keys.has(key)) throw Error("Duplicate revision");
    keys.add(key);
  }
  return x.lessons as Lesson[];
}
export function LessonLibrary() {
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [practice, setPractice] = useState<Practice[] | null>(null);
  const [selected, setSelected] = useState("");
  const [draftQuery, setDraftQuery] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (location.hostname !== "127.0.0.1" || location.protocol !== "http:") return;
    const controller = new AbortController();
    fetch("/api/practice", { signal: controller.signal }).then((r) => { if (!r.ok) throw Error(); return r.json(); }).then((value) => {
      if (!Array.isArray(value.lessons)) throw Error();
      const rows = value.lessons as Practice[];
      setPractice(rows);
      const ready = rows.filter((row) => row.ready);
      setSelected((ready.find((row) => row.id.startsWith("tutorial-")) ?? ready.find((row) => /lucina.*ash|ash.*lucina/i.test(row.title)) ?? ready[0])?.id ?? "");
    }).catch(() => { if (!controller.signal.aborted) setPractice(null); });
    return () => controller.abort();
  }, []);
  const chosen = practice?.find((row) => row.ready && row.id === selected);
  const launch = async () => {
    if (!chosen || busy) return;
    setBusy(true); setFeedback("");
    try {
      const response = await fetch("/api/practice/launch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lessonId: chosen.id, revision: chosen.revision }) });
      if (!response.ok) { const body = await response.json(); throw Error(body.message || "Could not open practice."); }
      setFeedback("Opening in MDPro3.");
    } catch (error) { setFeedback(error instanceof Error ? error.message : "Could not open practice."); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    const controller = new AbortController();
    fetch("/generated/lessons/index.json", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error("Index unavailable");
        return r.json();
      })
      .then((value) => {
        setLessons(validateIndex(value));
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  const latest =
    lessons?.filter(
      (row) =>
        !lessons.some(
          (other) => other.id === row.id && other.revision > row.revision,
        ),
    ) ?? [];
  const filtered = latest.filter((row) =>
    [
      row.title,
      row.guide,
      ...row.tags,
      ...row.variants,
      ...row.requirements,
      ...(row.starters ?? []),
      row.deck ?? "",
      ...(row.interactions ?? []),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <main className="lesson-library">
      <header className="lesson-library-nav">
        <a href="#library">← FIELD GUIDE</a>
        <span>LESSON STUDIO / LIBRARY</span>
        <a href="#lesson-designer">DESIGN A LESSON ↗</a>
      </header>
      {practice?.length ? <h1 className="lesson-library-compact-title">Lesson library</h1> : <div className="lesson-library-hero">
        <p className="lesson-library-kicker">THE STUDY DESK / 01</p>
        <h1>
          Practice the line.
          <br />
          <em>Know the fork.</em>
        </h1>
        <p>
          Explore published lessons and take your practice into the desktop
          player.
        </p>
        <a className="lesson-library-cta" href="#lesson-designer">
          Open lesson designer →
        </a>
      </div>}
      <section className="local-practice" aria-labelledby="practice-heading">
        <h2 id="practice-heading">3D practice</h2>
        <p>Open a lesson in the separate MDPro3 desktop app.</p>
        {practice === null ? <p>Start the local practice server and open this site at http://127.0.0.1:8765/#lesson-library to use MDPro3 practice.</p> : <>
          {practice.some((row) => row.ready) ? <>
            <div className="local-practice-controls"><label>Choose a practice lesson<select value={selected} onChange={(e) => { setSelected(e.target.value); setFeedback(""); }}>
              {["Tutorials", "Interruptions"].map((group) => <optgroup key={group} label={group}>{practice.filter((row) => row.ready && (row.id.startsWith("tutorial-") === (group === "Tutorials"))).map((row) => <option key={`${row.id}/${row.revision}`} value={row.id}>{row.title}</option>)}</optgroup>)}
            </select></label>
            <button type="button" disabled={busy || !chosen} onClick={launch}>{busy ? "Opening…" : "Open in MDPro3"}</button></div>
            {chosen && <><p>{chosen.objective}</p>{chosen.id.startsWith("tutorial-") && chosen.steps.length > 0 && <details><summary>Tutorial steps</summary><ol>{chosen.steps.map((step, index) => <li key={index}>{step.replace(/^\s*\d+\.\s*/, "")}</li>)}</ol></details>}</>}
            {feedback && <p role="status">{feedback}</p>}
          </> : <p>{practice.find((row) => row.reason.startsWith("Set YGOTOOLS_MDPRO3_ROOT"))?.reason ?? "No verified local practice lessons are ready yet."}</p>}
          {practice.some((row) => !row.ready && row.reason.startsWith("Set YGOTOOLS_MDPRO3_ROOT")) && <details><summary>App unavailable ({practice.filter((row) => !row.ready && row.reason.startsWith("Set YGOTOOLS_MDPRO3_ROOT")).length})</summary>
            <p>These verified lessons need a compatible MDPro3 runtime before they can launch.</p>
            <ul>{practice.filter((row) => !row.ready && row.reason.startsWith("Set YGOTOOLS_MDPRO3_ROOT")).map((row) => <li key={`${row.id}/${row.revision}`}>{row.title}</li>)}</ul>
          </details>}
          {practice.some((row) => !row.ready && !row.reason.startsWith("Set YGOTOOLS_MDPRO3_ROOT")) && <details><summary>Browse unverified drafts ({practice.filter((row) => !row.ready && !row.reason.startsWith("Set YGOTOOLS_MDPRO3_ROOT")).length})</summary>
            <p>These lessons have not been verified for native execution.</p>
            <label>Search drafts<input placeholder="Title, tutorial, source or step" value={draftQuery} onChange={(e) => setDraftQuery(e.target.value)} /></label>
            {practice.filter((row) => !row.ready && !row.reason.startsWith("Set YGOTOOLS_MDPRO3_ROOT") && [row.id, row.title, row.objective, row.provenance, ...row.steps].join(" ").toLowerCase().includes(draftQuery.toLowerCase())).map((row) => <article key={`${row.id}/${row.revision}`}><h3>{row.title}</h3><p>{row.provenance}</p><p>{row.objective}</p><p>{row.reason}</p><details><summary>Decision steps</summary><ol>{row.steps.map((step, index) => <li key={index}>{step.replace(/^\s*\d+\.\s*/, "")}</li>)}</ol></details></article>)}
          </details>}
        </>}
      </section>
      {!(lessons?.length === 0 && practice?.length) && <><h2>Lesson library</h2>
      <p>
        Choose a lesson to open the separate desktop player. Your browser may
        ask for permission. You can also download the file and choose Open
        Lesson in the app.
      </p>
      <label>
        Search lessons{" "}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Title, deck, card or interaction"
        />
      </label>
      </>}
      {error ? (
        <p role="alert">
          Lesson index unavailable. Rebuild the site to generate it.
        </p>
      ) : !lessons ? (
        <p>Loading lessons…</p>
      ) : !lessons.length && practice?.length ? null : !lessons.length ? (
        <div className="lesson-library-empty">
          <span>YOUR FIRST LINE STARTS HERE</span>
          <h3>No lessons have been published yet.</h3>
          <p>
            Build a branching lesson, export your draft, then verify it in the
            desktop player.
          </p>
          <a className="lesson-library-cta" href="#lesson-designer">
            Create a lesson →
          </a>
        </div>
      ) : !filtered.length ? (
        <p>No lessons match your search.</p>
      ) : (
        filtered.map((row) => (
          <article key={row.id}>
            <h2>{row.title}</h2>
            <p>
              {row.guide} · Revision {row.revision} · {row.variants.join(", ")}
            </p>
            <p>{row.tags.join(" · ")}</p>
            {row.withdrawn ? (
              <p>
                Withdrawn{row.successor ? ` · Successor: ${row.successor}` : ""}
              </p>
            ) : row.unavailable || row.missing.length ? (
              <p>
                Unavailable: {row.reason || "Missing published card IDs"} {row.missing.join(", ")}
                .
              </p>
            ) : (
              <>
                <a
                  href={`ygolesson://open/${encodeURIComponent(row.id)}?revision=${row.revision}`}
                >
                  Open lesson
                </a>{" "}
                ·{" "}
                <a
                  href={`/generated/lessons/${encodeURIComponent(row.id)}/${row.revision}.ygolesson`}
                  download
                >
                  Download lesson
                </a>
                <p>
                  Your browser may ask to open the desktop app. You can also
                  download the file and use Open Lesson in the app.
                </p>
                <p>
                  Published requirements: {row.requirements.join(", ")}. The
                  desktop app checks your installed cards.
                </p>
              </>
            )}
            {lessons.filter(
              (old) => old.id === row.id && old.revision < row.revision,
            ).length > 0 && (
              <details>
                <summary>Older revisions</summary>
                {lessons
                  .filter(
                    (old) => old.id === row.id && old.revision < row.revision,
                  )
                  .sort((a, b) => b.revision - a.revision)
                  .map((old) => (
                    <div key={old.revision}>
                      <span>Revision {old.revision}: </span>
                      {old.withdrawn ? (
                        "Withdrawn"
                      ) : old.unavailable || old.missing.length ? (
                        `Unavailable: ${old.reason || "Missing published card IDs"} ${old.missing.join(", ")}`
                      ) : (
                        <>
                          <a
                            href={`ygolesson://open/${old.id}?revision=${old.revision}`}
                          >
                            Open lesson
                          </a>{" "}
                          ·{" "}
                          <a
                            href={`/generated/lessons/${old.id}/${old.revision}.ygolesson`}
                            download
                          >
                            Download lesson
                          </a>
                        </>
                      )}
                    </div>
                  ))}
              </details>
            )}
          </article>
        ))
      )}
    </main>
  );
}
