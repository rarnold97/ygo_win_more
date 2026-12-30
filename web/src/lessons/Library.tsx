import { useEffect, useState } from "react";
import "./Library.css";
import markdown from "../duelingbook/toon_vs_meta.md?raw";
import { parseLinks } from "../duelingbook/engine";
import { NativeLaunch, type CatalogRow } from "./NativeLaunch";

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
  const bounded = (v: unknown) =>
    typeof v === "string" && Array.from(v).length <= 2000;
  const keys = new Set<string>();
  for (const item of x.lessons) {
    if (!item || typeof item !== "object") throw Error("Invalid row");
    const r = item as Record<string, unknown>;
    const strings = (v: unknown) =>
      Array.isArray(v) && v.length <= 512 && v.every((s) => bounded(s));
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
      (r.length === 0 &&
        !r.unavailable &&
        !r.withdrawn &&
        !(r.missing as number[]).length) ||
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
  const [rows, setRows] = useState<CatalogRow[] | null>(null);
  const [published, setPublished] = useState<Lesson[] | null>(null);
  const [publishedError, setPublishedError] = useState(false);
  const [saved, setSaved] = useState<CatalogRow[]>([]);
  const [savedState, setSavedState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [guide, setGuide] = useState("all");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/generated/lessons/index.json", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((value) => setPublished(validateIndex(value)))
      .catch(() => {
        if (!controller.signal.aborted) setPublishedError(true);
      });
    fetch("/api/replays", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        const selections: [string, number, number][] = Array.isArray(
          data.selections,
        )
          ? data.selections
          : [];
        const recordings = Array.isArray(data.replays) ? data.replays : [];
        for (const recording of recordings) {
          if (!selections.some(([id]) => id === recording.id))
            selections.push([recording.id, 1, 1]);
        }
        setSavedState("ready");
        setSaved(
          selections.map(([id, match, game]) => {
            const recording = recordings.find(
              (r: { id: string }) => r.id === id,
            );
            const sourceUrl = `https://www.duelingbook.com/replay?id=${encodeURIComponent(id)}&match=${match}&game=${game}`;
            return {
              id: `db-${id}-m${match}-g${game}`,
              revision: 1,
              title: `${recording?.player || id} vs ${recording?.opponent || "Unknown"} · Match ${match} · Game ${game}`,
              objective: recording?.cards?.join(", "),
              kind: "replay",
              ready: false,
              reason: "This game has not been prepared yet.",
              sourceUrl,
            };
          }),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setSavedState("error");
      });
    fetch("/api/practice", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then((data) => {
        if (!Array.isArray(data.lessons)) throw Error();
        const known: CatalogRow[] = parseLinks(markdown).map((link) => ({
          id: `db-${link.id}-m${link.match}-g${link.game}`,
          revision: 1,
          title: `Toon vs ${link.opponent} · ${link.id} · Match ${link.match} · Game ${link.game}`,
          kind: "replay",
          guideId: "toon",
          ready: false,
          reason: "This game has not been prepared yet.",
          sourceUrl: link.url,
        }));
        const ids = new Set(data.lessons.map((row: CatalogRow) => row.id));
        setRows([
          ...data.lessons.map((row: CatalogRow) => {
            const replay = /^db-(.+)-m(\d+)-g(\d+)$/.exec(row.id);
            const info =
              known.find((item) => item.id === row.id) ??
              (replay
                ? known.find((item) =>
                    item.id.startsWith(`db-${replay[1]}-m${replay[2]}-g`),
                  )
                : undefined);
            const source = info?.sourceUrl
              ? new URL(info.sourceUrl)
              : undefined;
            if (source && replay) source.searchParams.set("game", replay[3]);
            return info
              ? {
                  ...info,
                  ...row,
                  guideId: row.guideId || info.guideId,
                  objective: [info.title, row.objective]
                    .filter(Boolean)
                    .join(" · "),
                  sourceUrl: source?.href,
                }
              : row;
          }),
          ...known.filter((row) => !ids.has(row.id)),
        ]);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  const filtered =
    (rows &&
      [
        ...rows.map((row) => {
          const info = saved.find((item) => item.id === row.id);
          return info
            ? {
                ...row,
                objective: [row.objective, info.title, info.objective]
                  .filter(Boolean)
                  .join(" · "),
                sourceUrl: row.sourceUrl || info.sourceUrl,
              }
            : row;
        }),
        ...saved.filter((item) => !rows.some((row) => row.id === item.id)),
      ].filter(
        (row) =>
          (kind === "all" || (row.kind ?? "practice") === kind) &&
          (guide === "all" || row.guideId === guide) &&
          [
            row.title,
            row.id,
            row.guideId,
            row.comboId,
            row.objective,
            row.provenance,
            ...(row.steps ?? []),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      )) ??
    [];
  const filteredPublished =
    published?.filter(
      (row) =>
        (kind === "all" || kind === "published") &&
        (guide === "all" || row.guide === guide) &&
        [
          row.title,
          row.guide,
          row.id,
          ...row.tags,
          ...row.variants,
          ...row.requirements,
          ...(row.starters ?? []),
          row.deck ?? "",
          ...(row.interactions ?? []),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()) &&
        !published.some(
          (other) => other.id === row.id && other.revision > row.revision,
        ),
    ) ?? [];
  const active = filtered.filter((row) => row.kind !== "study");
  const drafts = filtered.filter((row) => row.kind === "study");
  return (
    <div className="lesson-library">
      <header className="lesson-library-hero">
        <p className="lesson-library-kicker">THE STUDY DESK</p>
        <h1>Replay and lesson library</h1>
        <p>
          Browse prepared games and lessons from every guide. Open a selection
          in standalone MDPro3.
        </p>
      </header>
      <label>
        Search catalogue{" "}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Title, deck, guide or step"
        />
      </label>{" "}
      <label>
        Filter by type{" "}
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="all">All types</option>
          <option value="guided">Guided lessons</option>
          <option value="replay">Replays</option>
          <option value="practice">Practice</option>
          <option value="study">Study drafts</option>
          <option value="published">Published lessons</option>
        </select>
      </label>
      <label>
        Filter by guide{" "}
        <select value={guide} onChange={(e) => setGuide(e.target.value)}>
          <option value="all">All guides</option>
          {[
            ...new Set([
              ...(rows?.flatMap((row) => (row.guideId ? [row.guideId] : [])) ??
                []),
              ...(published?.map((row) => row.guide).filter(Boolean) ?? []),
            ]),
          ]
            .sort()
            .map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
        </select>
      </label>
      {savedState === "loading" && <p role="status">Loading saved replays…</p>}
      {savedState === "error" && (
        <p role="status">
          Saved replays unavailable. Other catalogue results are shown.
        </p>
      )}
      {error ? (
        <p role="alert">
          Local playback server unavailable. Start the local site server to
          browse the catalogue.
        </p>
      ) : !rows ? (
        <p>Loading catalogue…</p>
      ) : !filtered.length ? (
        savedState !== "ready" ||
        (published === null && !publishedError) ||
        filteredPublished.length ? null : (
          <p>No items match your search.</p>
        )
      ) : (
        <>
          {active.map((row) => (
            <article key={`${row.id}/${row.revision}`}>
              <h2>{row.title}</h2>
              <p>
                {row.kind ?? "practice"}
                {row.guideId ? ` · ${row.guideId}` : ""} · Revision{" "}
                {row.revision}
              </p>
              {row.objective && <p>{row.objective}</p>}
              {!!row.steps?.length && (
                <details>
                  <summary>Tutorial steps</summary>
                  <ol>
                    {row.steps.map((step, i) => (
                      <li key={i}>{step.replace(/^\s*\d+\.\s*/, "")}</li>
                    ))}
                  </ol>
                </details>
              )}
              <NativeLaunch row={row} />
              {row.sourceUrl && (
                <p>
                  <a href={row.sourceUrl} target="_blank" rel="noreferrer">
                    Duelingbook ↗
                  </a>{" "}
                  {!row.ready && (
                    <>
                      {" "}
                      · Prepare:{" "}
                      <code>{`./winmore_cli convert '${row.sourceUrl}' --json recording.json --art`}</code>
                    </>
                  )}
                </p>
              )}
            </article>
          ))}
          {drafts.length > 0 && (
            <section>
              <h2>Study drafts</h2>
              <p>
                These entries are for study and are not verified for native
                playback.
              </p>
              {drafts.map((row) => (
                <article key={`${row.id}/${row.revision}`}>
                  <h3>{row.title}</h3>
                  {row.objective && <p>{row.objective}</p>}
                  {row.provenance && <p>{row.provenance}</p>}
                  {!!row.steps?.length && (
                    <details>
                      <summary>Decision steps</summary>
                      <ol>
                        {row.steps.map((step, i) => (
                          <li key={i}>{step.replace(/^\s*\d+\.\s*/, "")}</li>
                        ))}
                      </ol>
                    </details>
                  )}
                  <NativeLaunch row={row} />
                </article>
              ))}
            </section>
          )}
        </>
      )}
      <section>
        <h2>Published lessons</h2>
        {publishedError ? (
          <p>Published lesson index unavailable.</p>
        ) : !published ? (
          <p>Loading published lessons…</p>
        ) : published.length === 0 ? (
          <p>No published lessons.</p>
        ) : (
          filteredPublished.map((row) => (
            <article key={row.id}>
              <h3>{row.title}</h3>
              <p>
                {row.guide} · Revision {row.revision}
              </p>
              {[
                row,
                ...published
                  .filter(
                    (old) => old.id === row.id && old.revision < row.revision,
                  )
                  .sort((a, b) => b.revision - a.revision),
              ].map((item) => (
                <div key={item.revision}>
                  Revision {item.revision}:{" "}
                  {item.withdrawn ? (
                    "Withdrawn"
                  ) : item.unavailable || item.missing.length ? (
                    `Unavailable: ${item.reason || "Missing cards"}`
                  ) : (
                    <>
                      <a
                        href={`/generated/lessons/${encodeURIComponent(item.id)}/${item.revision}.ygolesson`}
                        download
                      >
                        Download lesson
                      </a>
                      {(() => {
                        const local = rows?.find(
                          (r) =>
                            r.id === item.id &&
                            r.revision === item.revision &&
                            r.sha256 === item.sha256 &&
                            r.ready,
                        );
                        return local ? (
                          <NativeLaunch
                            key={`${local.id}/${local.revision}`}
                            row={local}
                          />
                        ) : (
                          <span>
                            {" "}
                            · Native playback unavailable for this revision.
                          </span>
                        );
                      })()}
                    </>
                  )}
                </div>
              ))}
            </article>
          ))
        )}
      </section>
      <p>
        <a href="#duelingbook">Browse Toon replay selections →</a> ·{" "}
        <a href="#lesson-designer">Open lesson designer →</a>
      </p>
    </div>
  );
}
