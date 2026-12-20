import type { Advice1, Citation, MetaEdition } from "./generated/metaEdition";

export function sampleDates(edition: MetaEdition) {
  const report = edition.report;
  if (!report || report.effective !== edition.effective) return null;
  const ids = new Set(report.sample_ids);
  const dates = (edition.observations ?? [])
    .filter((o) => ids.has(o.id))
    .map((o) => Date.parse(o.event_at))
    .filter(Number.isFinite)
    .map((time) => new Date(time).toISOString().slice(0, 10))
    .sort();
  if (
    !dates.length ||
    dates.length !== ids.size ||
    ids.size !== report.sample_size ||
    dates[0] < report.effective ||
    dates[dates.length - 1] > report.collection_cutoff
  )
    return null;
  return [dates[0], dates[dates.length - 1]];
}

export function differences(a: MetaEdition, b: MetaEdition) {
  const x = a.report,
    y = b.report;
  const reasons: string[] = [];
  if (a.format !== b.format || a.region !== b.region)
    reasons.push("Different format or region");
  if (a.effective !== b.effective || a.banlist_digest !== b.banlist_digest)
    reasons.push("Different banlist");
  if (!x || !y) return [...reasons, "Missing ranking report"];
  // v1 collections are cumulative from the effective date, even after the cap rolls over.
  if (x.effective <= y.collection_cutoff && y.effective <= x.collection_cutoff)
    reasons.push("Overlapping collection windows");
  if (x.cohort !== y.cohort) reasons.push("Different cohort");
  if (
    x.version !== y.version ||
    x.method !== y.method ||
    a.method_version !== b.method_version
  )
    reasons.push("Different method versions");
  if (x.rule_version !== y.rule_version || x.rule_digest !== y.rule_digest)
    reasons.push("Different classification rules");
  if (x.sample_ids.some((id) => y.sample_ids.includes(id)))
    reasons.push("Overlapping finish IDs");
  const left = sampleDates(a),
    right = sampleDates(b);
  if (!left || !right) reasons.push("Incomplete sample dates");
  else if (left[0] <= right[1] && right[0] <= left[1])
    reasons.push("Overlapping sample windows");
  return reasons;
}
export function comparable(a: MetaEdition, b: MetaEdition): boolean {
  return differences(a, b).length === 0;
}

export function Source({ source: s }: { source: Citation }) {
  return (
    <span>
      {s.id}: {s.url ? <a href={s.url}>{s.title}</a> : s.title}
      {s.start_line && ` · lines ${s.start_line}–${s.end_line}`}
      {s.source_date && ` · dated ${s.source_date}`} · Retrieved {s.retrieved}
    </span>
  );
}
export function Evidence({
  edition,
  tip: a,
}: {
  edition: MetaEdition;
  tip: Advice1;
}) {
  const refs = new Set([...a.citations, ...(a.review?.citations ?? [])]);
  return (
    <>
      <h4>{a.action}</h4>
      <p>
        Scope: {a.opponent_variant_id ?? "Parent"} · {a.category} ·{" "}
        {a.direction} · {a.basis} {a.creator_ids?.join(", ")}
        {a.rating && ` · Priority: ${a.rating}`}
      </p>
      <p>
        {a.cards
          .map((id) => edition.cards.find((c) => c.id === id)?.name ?? id)
          .join(", ")}
      </p>
      {a.comparison && (
        <p>
          Answers: {a.comparison.answers} · Target: {a.comparison.target} ·
          Timing: {a.comparison.timing}
        </p>
      )}
      <p>
        Window: {a.window} · Trigger: <span>{a.trigger}</span>
      </p>
      <p>{a.rationale}</p>
      {a.caveat && <p>Caveat / alternative: {a.caveat}</p>}
      <strong>Sources</strong>
      <ul>
        {edition.citations
          .filter((s) => refs.has(s.id))
          .map((s) => (
            <li key={s.id}>
              <Source source={s} />
            </li>
          ))}
      </ul>
    </>
  );
}

const labels = {
  "hand-trap": "Hand traps",
  "board-breaker": "Board breakers",
  side: "Side cards",
};
export function CounterMatrix({
  edition,
  category,
}: {
  edition: MetaEdition;
  category: "hand-trap" | "board-breaker" | "side";
}): React.JSX.Element {
  const ranked = edition.report?.rows ?? [];
  const parents = new Map(ranked.map((r) => [r.parent_id, r.name]));
  const tips = edition.advice.filter(
    (a) =>
      a.category === category &&
      a.status === "reviewed" &&
      a.citations.length &&
      edition.matchups.some(
        (m) =>
          m.parent_id === a.opponent_id &&
          m.advice_ids.includes(a.id) &&
          (!a.opponent_variant_id || m.variant_id === a.opponent_variant_id),
      ),
  );
  for (const m of edition.matchups)
    if (
      !parents.has(m.parent_id) &&
      tips.some((t) => t.opponent_id === m.parent_id)
    )
      parents.set(m.parent_id, m.variant_id ? m.parent_id : m.title);
  const cards = edition.cards.filter((c) =>
    tips.some((a) => a.cards[0] === c.id),
  );
  return (
    <section className="counter">
      <h2>{labels[category]}</h2>
      <div
        className="meta-scroll"
        tabIndex={0}
        role="region"
        aria-label={labels[category]}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">Opponent</th>
              {cards.length ? (
                cards.map((c) => (
                  <th scope="col" key={c.id}>
                    {c.name}
                  </th>
                ))
              ) : (
                <th scope="col">Coverage</th>
              )}
            </tr>
          </thead>
          <tbody>
            {[...parents].map(([id, name], i) => (
              <tr key={id}>
                <th scope="row">
                  {i < ranked.length
                    ? `${i + 1}. ${name}`
                    : `Teaching · ${name}`}
                </th>
                {!cards.length && <td>Unknown</td>}
                {cards.map((c) => {
                  const cell = tips
                    .filter((t) => t.opponent_id === id && t.cards[0] === c.id)
                    .sort(
                      (a, b) =>
                        (a.opponent_variant_id ?? "").localeCompare(
                          b.opponent_variant_id ?? "",
                        ) || a.direction.localeCompare(b.direction),
                    );
                  return (
                    <td key={c.id}>
                      {cell.length
                        ? cell.map((a) => {
                            const variant = a.opponent_variant_id
                              ? edition.matchups.find(
                                  (m) =>
                                    m.parent_id === id &&
                                    m.variant_id === a.opponent_variant_id &&
                                    m.advice_ids.includes(a.id),
                                )?.title
                              : "Parent";
                            return (
                              <button
                                key={a.id}
                                type="button"
                                aria-haspopup="dialog"
                                aria-label={[
                                  name,
                                  c.name,
                                  variant,
                                  a.direction,
                                  a.rating ?? "Unknown",
                                  a.comparison?.answers,
                                  a.window,
                                ].join(" · ")}
                                title={a.window}
                                data-rating={a.rating}
                                onClick={(e) => {
                                  e.currentTarget.focus();
                                  (
                                    document.getElementById(
                                      `tip-${a.id}`,
                                    ) as HTMLDialogElement
                                  ).showModal();
                                }}
                              >
                                {variant} · {a.direction}
                                <strong>{a.rating ?? "Unknown"}</strong>
                                {a.comparison &&
                                  `Answers: ${a.comparison.answers} · ${a.comparison.timing.replaceAll("-", " ")}`}
                              </button>
                            );
                          })
                        : "Unknown"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tips.map((a) => (
        <dialog key={a.id} id={`tip-${a.id}`} aria-labelledby={`title-${a.id}`}>
          <button onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
            Close
          </button>
          <h3 id={`title-${a.id}`}>
            {a.opponent_id} · {a.opponent_variant_id ?? "Parent"} ·{" "}
            {labels[category]}
          </h3>
          <Evidence edition={edition} tip={a} />
        </dialog>
      ))}
    </section>
  );
}
