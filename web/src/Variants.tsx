import type { Card, Deck, Guide, Source } from "./generated/content";
import type { StudyBundle } from "./generated/study";
import { guideHref } from "./navigation";

export function Variants({
  guide,
  study,
  variantId,
  cards = [],
  decks = [],
  sources = [],
}: {
  guide: Guide;
  study: StudyBundle;
  variantId?: string;
  cards?: Card[];
  decks?: Deck[];
  sources?: Source[];
}): React.JSX.Element {
  const active = guide.variants?.find((v) => v.id === variantId);
  const names = new Map(cards.map((c) => [c.id, c.name]));
  const href = (section: string) => guideHref(guide.id, section, variantId);
  const cite = (id: string) => (
    <a key={id} href={href("source-" + id)}>
      {sources.find((s) => s.id === id)?.title ?? id} ↗
    </a>
  );
  const rows =
    study.usage?.filter(
      (r) => r.guide_id === guide.id && r.variant_id === variantId,
    ) ?? [];
  return (
    <section id="variants" className="section-block variant-study">
      <div className="section-kicker">
        TCG Advanced · {guide.banlist} to {guide.as_of}
      </div>
      <h2>Variants</h2>
      <nav aria-label="Study variant">
        <a
          href={guideHref(guide.id, "variants")}
          aria-current={!variantId ? "page" : undefined}
        >
          All variants
        </a>
        {guide.variants?.map((v) => (
          <a
            key={v.id}
            href={guideHref(guide.id, "variants", v.id)}
            aria-current={active === v ? "page" : undefined}
          >
            {v.title}
          </a>
        ))}
      </nav>
      {guide.variants
        ?.filter((v) => !active || v === active)
        .map((v) => (
          <p key={v.id}>
            <strong>{v.title}</strong> · {v.summary}
          </p>
        ))}
      <a href={href("decklists")}>
        Inspect Main, Extra and Side · Compare or export →
      </a>
      {["Tournament", "Creator"].map((kind) => (
        <div key={kind}>
          <h3>{kind} lists</h3>
          {decks
            .filter((d) =>
              d.sources?.some((id) =>
                sources.some(
                  (s) => s.id === id && s.kind === kind.toLowerCase(),
                ),
              ),
            )
            .map((d) => {
              const result = study.classifications?.[d.id!];
              return (
                <details key={d.id}>
                  <summary>{d.title}</summary>
                  {result && (
                    <>
                      <p>
                        Classification ·{" "}
                        {result.variant_id ??
                          "Unresolved (study placement only)"}{" "}
                        · rules {result.rule_version}
                      </p>
                      {Object.entries(result.matched_cards)
                        .filter(([key]) => key !== "override")
                        .map(([key, ids]) => (
                          <p key={key}>
                            {key}:{" "}
                            {ids.map((id) => names.get(id) ?? id).join(", ")}
                          </p>
                        ))}
                      {result.override && (
                        <p>
                          {result.override.reason}{" "}
                          {result.override.citations.map(cite)}
                        </p>
                      )}
                    </>
                  )}
                  <div className="citation-line">{d.sources?.map(cite)}</div>
                </details>
              );
            })}
          {!decks.some((d) =>
            d.sources?.some((id) =>
              sources.some((s) => s.id === id && s.kind === kind.toLowerCase()),
            ),
          ) && (
            <p>
              No {kind.toLowerCase()} reference list published here.{" "}
              <a href={href("sources")}>Check sources</a>
            </p>
          )}
        </div>
      ))}
      <h3>Tournament inclusion</h3>
      <p>
        Collected top-eight finishes, counted once per variant and card per
        known zone. Not field share or win rate. Creator lists, comparisons and
        imports never change these counts. Release checks cover examples, not
        the complete cohort; inclusion does not establish legality.
      </p>
      {study.unresolved?.[guide.id] != null && (
        <p>
          {study.unresolved[guide.id]} unresolved variants excluded.{" "}
          {guide.sections?.some((s) => s.id === "sample") && (
            <a href={href("sample")}>
              Review sample limits and hybrid exclusions.
            </a>
          )}
        </p>
      )}
      {!active ? (
        <p>Select a variant for zone rates. No pooled estimate.</p>
      ) : (
        ["main", "extra", "side"].map((zone) => {
          const sample = study.samples?.find(
            (s) =>
              s.guide_id === guide.id &&
              s.variant_id === variantId &&
              s.zone === zone,
          );
          const rates = rows
            .filter((r) => r.zone === zone)
            .sort((a, b) => b.numerator - a.numerator);
          return (
            <details key={zone} className="usage-report">
              <summary>
                {zone.toUpperCase()} ·{" "}
                {sample?.denominator
                  ? sample.denominator +
                    (sample.denominator === 1
                      ? " finish through "
                      : " finishes through ") +
                    sample.cutoff
                  : "Inclusion unavailable"}
              </summary>
              {!!sample?.denominator && !rates.length && (
                <p>No cards observed</p>
              )}
              {!!sample?.denominator && !!rates.length && (
                <table>
                  <thead>
                    <tr>
                      <th>Card</th>
                      <th>Included</th>
                      <th>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rates.map((r) => (
                      <tr key={r.card}>
                        <td>{names.get(r.card) ?? "Passcode " + r.card}</td>
                        <td>
                          {r.numerator} / {r.denominator}
                        </td>
                        <td>
                          {((100 * r.numerator) / r.denominator).toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </details>
          );
        })
      )}
      {study.advice
        ?.filter((a) => guide.advice_ids?.includes(a.id))
        .map((a) => (
          <article key={a.id} className="engine-panel">
            <span className="eyebrow">
              {a.basis} · {a.direction} · vs {a.opponent_id}{" "}
              {a.opponent_variant_id}{" "}
              {a.player_variant_id && " · playing " + a.player_variant_id}
            </span>
            <h3>{a.window}</h3>
            <p>
              {a.trigger} <strong>{a.action}</strong>
            </p>
            <p>
              {a.rationale} {a.caveat}
            </p>
            <div className="citation-line">{a.citations.map(cite)}</div>
          </article>
        ))}
    </section>
  );
}
