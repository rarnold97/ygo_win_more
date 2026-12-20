import {
  CounterMatrix,
  Evidence,
  Source,
  comparable,
  differences,
  sampleDates,
} from "./CounterMatrix";
import type { EditionEntry } from "./generated/metaIndex";
import { useEffect, useState } from "react";
import type { MetaIndex } from "./generated/metaIndex";
import type { MetaEdition } from "./generated/metaEdition";
import { metaHref } from "./navigation";

export function focusMeta(target: HTMLElement | null) {
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ behavior: "instant", block: "start" });
}

const text = (value: unknown): value is string => typeof value === "string";
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(text);
export function publicLink(value: unknown): value is string {
  if (!text(value) || !/^https?:\/\//i.test(value) || /[\s\\]/.test(value))
    return false;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, "");
    return (
      !url.username &&
      !url.password &&
      host.includes(".") &&
      !/\.(local|localhost|internal|lan|home\.arpa)$/.test(host) &&
      !/^\d+\.\d+\.\d+\.\d+$/.test(host)
    );
  } catch {
    return false;
  }
}
const dictionary = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const count = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

const zoneUsage = (value: unknown) =>
  dictionary(value) &&
  Object.values(value).every(
    (zone) =>
      dictionary(zone) &&
      Object.values(zone).every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          count(pair[0]) &&
          count(pair[1]) &&
          pair[1] > 0 &&
          pair[0] <= pair[1],
      ),
  );

function useEdition(entry?: EditionEntry) {
  const [edition, setEdition] = useState<MetaEdition | null>();
  useEffect(() => {
    setEdition(undefined);
    if (!entry) return;
    const controller = new AbortController();
    fetch(`/generated/meta/editions/${entry.id}.json`, {
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const snapshot: MetaEdition = await r.json();
        if (
          snapshot.id !== entry.id ||
          snapshot.digest !== entry.digest ||
          ![
            snapshot.cutoff,
            snapshot.kind,
            snapshot.changes,
            snapshot.format,
            snapshot.effective,
            snapshot.published_at,
          ].every(text) ||
          !count(snapshot.revision) ||
          (snapshot.zone_usage !== undefined &&
            !zoneUsage(snapshot.zone_usage)) ||
          (snapshot.region !== undefined && !text(snapshot.region)) ||
          (snapshot.method_version !== undefined &&
            !count(snapshot.method_version)) ||
          (snapshot.observations !== undefined &&
            (!Array.isArray(snapshot.observations) ||
              !snapshot.observations.every(
                (o) =>
                  o &&
                  text(o.id) &&
                  text(o.event_at) &&
                  (o.event == null || text(o.event)) &&
                  (o.placement === undefined || Number.isFinite(o.placement)) &&
                  (o.citations === undefined || strings(o.citations)),
              ))) ||
          ![
            snapshot.advice,
            snapshot.matchups,
            snapshot.cards,
            snapshot.citations,
            snapshot.gaps,
          ].every(Array.isArray) ||
          !snapshot.matchups.every(
            (m) =>
              m &&
              [m.id, m.title, m.parent_id].every(text) &&
              (m.variant_id === null || text(m.variant_id)) &&
              strings(m.advice_ids),
          ) ||
          !snapshot.advice.every(
            (a) =>
              a &&
              [
                a.id,
                a.direction,
                a.category,
                a.status,
                a.window,
                a.trigger,
                a.action,
                a.rationale,
                a.caveat,
              ].every(text) &&
              (a.basis === undefined || text(a.basis)) &&
              (a.opponent_variant_id == null || text(a.opponent_variant_id)) &&
              (a.rating == null || text(a.rating)) &&
              (!a.comparison ||
                [
                  a.comparison.target,
                  a.comparison.timing,
                  a.comparison.answers,
                ].every(text)) &&
              (a.creator_ids == null || strings(a.creator_ids)) &&
              (!a.review || strings(a.review.citations)) &&
              Array.isArray(a.cards) &&
              a.cards.every(Number.isSafeInteger) &&
              strings(a.citations),
          ) ||
          !snapshot.cards.every(
            (c) => c && Number.isSafeInteger(c.id) && text(c.name),
          ) ||
          !snapshot.citations.every(
            (c) =>
              c &&
              [c.id, c.title, c.retrieved].every(text) &&
              (c.start_line == null || count(c.start_line)) &&
              (c.end_line == null || count(c.end_line)) &&
              (c.source_date == null || text(c.source_date)) &&
              (c.url === null || publicLink(c.url)),
          ) ||
          (snapshot.methods !== undefined && !strings(snapshot.methods)) ||
          (snapshot.report != null &&
            (!Array.isArray(snapshot.report.rows) ||
              !strings(snapshot.report.sample_ids) ||
              !Array.isArray(snapshot.observations) ||
              ![
                snapshot.report.version,
                snapshot.report.sample_size,
                snapshot.report.event_count,
                snapshot.report.missing_side,
                snapshot.report.outside_cap,
                snapshot.report.unranked,
                snapshot.report.below_top_ten,
              ].every(count) ||
              !text(snapshot.report.effective) ||
              (snapshot.report.parents !== undefined &&
                (!dictionary(snapshot.report.parents) ||
                  !Object.values(snapshot.report.parents).every(
                    (p) => p === null || text(p),
                  ))) ||
              (snapshot.report.card_names !== undefined &&
                (!dictionary(snapshot.report.card_names) ||
                  !Object.values(snapshot.report.card_names).every(text))) ||
              !snapshot.report.rows.every(
                (r) =>
                  r &&
                  text(r.name) &&
                  text(r.parent_id) &&
                  [r.share, r.wins, r.finishes, r.events].every(
                    Number.isFinite,
                  ),
              ) ||
              !dictionary(snapshot.report.exclusions) ||
              !Object.values(snapshot.report.exclusions).every(text) ||
              !zoneUsage(snapshot.report.zone_usage) ||
              ![
                snapshot.report.method,
                snapshot.report.cohort,
                snapshot.report.rule_version,
                snapshot.report.rule_digest,
                snapshot.report.collection_cutoff,
              ].every(text))) ||
          !strings(snapshot.gaps) ||
          (snapshot.banlist_source !== undefined &&
            (!publicLink(snapshot.banlist_source) ||
              !text(snapshot.banlist_retrieved)))
        )
          throw Error();
        if (!controller.signal.aborted) setEdition(snapshot);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEdition(null);
      });
    return () => controller.abort();
  }, [entry]);

  return edition && edition.id !== entry?.id ? undefined : edition;
}

function Snapshot({ edition }: { edition: MetaEdition }) {
  const r = edition.report,
    dates = sampleDates(edition);
  return (
    <div>
      <h3>
        {edition.cutoff} · r{edition.revision} · {edition.kind}
      </h3>
      <p>{edition.changes}</p>
      <p>
        {edition.format} · {edition.region} · Banlist effective{" "}
        {edition.effective} · Published {edition.published_at}
      </p>
      {r ? (
        <>
          <p>
            {r.cohort} · Collection {r.effective} – {r.collection_cutoff} ·
            Sample (UTC): {dates?.join(" – ") ?? "Unknown"}
          </p>
          <p>
            {r.sample_size} finishes · {r.event_count} named events · Missing
            Side: {r.missing_side} · Outside cap: {r.outside_cap}
          </p>
          <p>
            Unranked: {r.unranked} (
            {r.sample_size ? (100 * r.unranked) / r.sample_size : 0}%) · Below
            top ten: {r.below_top_ten}
          </p>
          <p>
            Method {edition.method_version} · {r.method} · Report v{r.version} ·
            Classification {r.rule_version} ({r.rule_digest.slice(0, 12)})
          </p>
          <div
            className="meta-scroll"
            tabIndex={0}
            role="region"
            aria-label="Rankings"
          >
            <table>
              <caption>
                Top-finish representation · not field usage or win rate
              </caption>
              <thead>
                <tr>
                  <th scope="col">Parent</th>
                  <th scope="col">Share</th>
                  <th scope="col">Finishes</th>
                  <th scope="col">Wins</th>
                  <th scope="col">Events</th>
                </tr>
              </thead>
              <tbody>
                {r.rows.map((row, i) => (
                  <tr key={row.parent_id}>
                    <th scope="row">
                      {i + 1}. {row.name}
                    </th>
                    <td>
                      {row.share.toLocaleString("en", {
                        style: "percent",
                        maximumFractionDigits: 2,
                      })}
                      <meter aria-label={row.name} value={row.share} />
                    </td>
                    <td>{row.finishes}</td>
                    <td>{row.wins}</td>
                    <td>{row.events}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary>
              Parent exclusions ({Object.keys(r.exclusions).length})
            </summary>
            {Object.entries(r.exclusions).map(([id, reason]) => (
              <p key={id}>
                {id}: {reason}
              </p>
            ))}
          </details>
        </>
      ) : (
        <p>Advice only · no ranking sample available.</p>
      )}
    </div>
  );
}

export function MetaGuide({
  index,
  editionId,
  matchupId,
}: {
  index: MetaIndex;
  editionId: string;
  matchupId?: string;
}): React.JSX.Element {
  const entries = index.editions ?? [];
  const entry = entries.find(
    (e) => e.id === (editionId === "current" ? index.current_id : editionId),
  );
  const edition = useEdition(entry);
  const [compareId, select] = useState("");
  const other = useEdition(entries.find((e) => e.id === compareId));
  const matchup = edition?.matchups.find((m) => m.id === matchupId);
  const ranked = new Set(edition?.report?.rows.map((r) => r.parent_id));
  const threats =
    edition?.advice.filter(
      (a) =>
        matchup?.advice_ids.includes(a.id) &&
        a.status === "reviewed" &&
        a.citations.length &&
        a.category === "endboard",
    ) ?? [];
  return (
    <>
      <h1 tabIndex={-1} ref={edition && !matchupId ? focusMeta : undefined}>
        Meta counter guide
      </h1>
      <nav aria-label="Edition history">
        {[...new Set(entries.map((e) => e.effective))]
          .sort()
          .reverse()
          .map((date) => (
            <section key={date}>
              <h2>Banlist effective {date}</h2>
              {entries
                .filter((e) => e.effective === date)
                .map((e) => (
                  <a key={e.id} href={metaHref(e.id)}>
                    {e.cutoff} · r{e.revision} · {e.kind}
                  </a>
                ))}
            </section>
          ))}
        <a href={metaHref("current")}>Return to latest</a>
      </nav>
      {!entry || edition === null ? (
        <p tabIndex={-1} ref={focusMeta} role="alert">
          Edition unavailable.
        </p>
      ) : !edition ? (
        <p role="status">Loading edition…</p>
      ) : matchupId && !matchup ? (
        <p tabIndex={-1} ref={focusMeta} role="alert">
          Matchup unavailable in this edition.{" "}
          <a href={metaHref(entry.id)}>Browse edition</a>
        </p>
      ) : (
        <article>
          <p>
            {entry.id === index.current_id
              ? index.stale
                ? "Outdated edition"
                : "Current edition"
              : "Historical edition"}
          </p>
          {index.stale && entry.id === index.current_id && (
            <strong>Stale</strong>
          )}
          <p>
            TCG Advanced · Evidence cutoff {entry.cutoff} · Published{" "}
            {entry.published_at} · Revision {entry.revision} · {entry.kind}
          </p>
          {entry.previous_id && (
            <a href={metaHref(entry.previous_id)}>Previous revision · </a>
          )}
          {matchup && (
            <p>
              Changes: {entry.changes} · Banlist effective {entry.effective} ·{" "}
              <a href={metaHref(entry.id)}>Browse edition</a>
            </p>
          )}
          <a href={metaHref(entry.id, matchupId)}>Permanent link</a>
          {matchup ? (
            <>
              <h2 tabIndex={-1} ref={focusMeta}>
                {matchup.title}
              </h2>
              <p>
                Opponent: {matchup.parent_id} · Variant:{" "}
                {matchup.variant_id ?? "Not specified"}
              </p>
              <section aria-labelledby="meta-threats">
                <h3 id="meta-threats">Known endboard threats</h3>
                {threats.length ? (
                  <ul>
                    {threats.map((a) => (
                      <li key={a.id}>
                        <Evidence edition={edition} tip={a} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No reviewed endboard threats available.</p>
                )}
              </section>
              {(["first", "second", "turn-zero", "either"] as const).map(
                (direction) => {
                  const tips = edition.advice.filter(
                    (a) =>
                      matchup.advice_ids.includes(a.id) &&
                      a.status === "reviewed" &&
                      a.category !== "endboard" &&
                      a.direction === direction,
                  );
                  return (
                    tips.length > 0 && (
                      <section key={direction}>
                        <h3>Direction: {direction}</h3>
                        {tips.map((a) => (
                          <section key={a.id}>
                            <Evidence edition={edition} tip={a} />
                          </section>
                        ))}
                      </section>
                    )
                  );
                },
              )}
            </>
          ) : (
            <>
              <h2>Top finishes</h2>
              {entries.length > 1 && (
                <label>
                  Compare with{" "}
                  <select
                    value={compareId}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="">No comparison</option>
                    {entries
                      .filter((e) => e.id !== entry.id)
                      .map((e) => (
                        <option value={e.id} key={e.id}>
                          {e.cutoff} · r{e.revision} · {e.kind}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {compareId && !other && (
                <p role="status">
                  {other === null
                    ? "Comparison unavailable"
                    : "Loading comparison…"}
                </p>
              )}
              {other &&
                (!comparable(edition, other) ? (
                  <p>
                    {differences(edition, other).join(" · ")}. Snapshots only;
                    no independent trend.
                  </p>
                ) : (
                  <div>
                    <h3>
                      Selected edition minus comparison · percentage points
                    </h3>
                    {edition.report!.rows.map((row) => {
                      const prior = other.report!.rows.find(
                        (r) => r.parent_id === row.parent_id,
                      );
                      return (
                        <p key={row.parent_id}>
                          {row.name}:{" "}
                          {prior
                            ? ((row.share - prior.share) * 100).toFixed(2)
                            : "Not comparable"}
                        </p>
                      );
                    })}
                  </div>
                ))}
              <div className={other ? "meta-pair" : ""}>
                <Snapshot edition={edition} />
                {other && <Snapshot edition={other} />}
              </div>
              {edition.methods?.map((m) => (
                <p key={m}>{m}</p>
              ))}
              {edition.report && (
                <details>
                  <summary>Sampled card inclusion · known zones</summary>
                  <table>
                    <thead>
                      <tr>
                        <th>Card</th>
                        <th>Main</th>
                        <th>Extra</th>
                        <th>Side</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(edition.report.card_names ?? {})
                        .sort((a, b) => a[1].localeCompare(b[1]))
                        .map(([id, name]) => (
                          <tr key={id}>
                            <th scope="row">{name}</th>
                            {["main", "extra", "side"].map((z) => {
                              const count = edition.report!.zone_usage[z]?.[id];
                              const total =
                                edition.report!.sample_size -
                                (z === "side"
                                  ? edition.report!.missing_side
                                  : 0);
                              return (
                                <td key={z}>
                                  {total
                                    ? count
                                      ? count.join("/")
                                      : "0/" + total
                                    : "Unknown"}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </details>
              )}
              {[true, false].map((isRanked) => {
                const matches = edition.matchups.filter(
                  (m) => ranked.has(m.parent_id) === isRanked,
                );
                return (
                  matches.length > 0 && (
                    <section key={String(isRanked)}>
                      <h2>
                        {isRanked
                          ? "Ranked matchups"
                          : "Unranked teaching entries"}
                      </h2>
                      {matches.map((m) => (
                        <p key={m.id}>
                          <a href={metaHref(editionId, m.id)}>{m.title}</a>
                        </p>
                      ))}
                    </section>
                  )
                );
              })}
              <p>
                Choose a rating for timing and sources. Parent advice is
                distinct from variant exceptions. Unknown means no supported
                rating. Side coverage does not prescribe cuts.
              </p>
              {(["hand-trap", "board-breaker", "side"] as const).map(
                (category) => (
                  <CounterMatrix
                    key={category}
                    edition={edition}
                    category={category}
                  />
                ),
              )}
            </>
          )}
          <h2>Evidence gaps</h2>
          {edition.gaps.map((g) => (
            <p key={g}>{g}</p>
          ))}
          <h2>Sources</h2>
          {edition.banlist_source && (
            <p>
              <a href={edition.banlist_source}>Banlist</a> · Retrieved{" "}
              {edition.banlist_retrieved}
            </p>
          )}
          {edition.citations
            .filter((c) => c.kind !== "tournament")
            .map((c) => (
              <p key={c.id}>
                <Source source={c} />
              </p>
            ))}
          {edition.observations?.length > 0 && (
            <details>
              <summary>
                Tournament observations ({edition.observations.length})
              </summary>
              {edition.observations.map((o) => (
                <p key={o.id}>
                  {o.event_at} · {o.event} · #{o.placement} ·{" "}
                  {edition.report?.sample_ids.includes(o.id)
                    ? (edition.report.parents?.[o.id] ?? "Unranked")
                    : "Outside sample"}{" "}
                  ·{" "}
                  {edition.citations
                    .filter((c) => o.citations?.includes(c.id))
                    .map((c) => (
                      <Source key={c.id} source={c} />
                    ))}
                </p>
              ))}
            </details>
          )}
        </article>
      )}
    </>
  );
}
