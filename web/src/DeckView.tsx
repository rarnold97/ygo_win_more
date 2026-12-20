import { useMemo, useState } from "react";
import type { Card, Deck, Finding, Source } from "./generated/content";
import { CardTile } from "./CardTile";
import { parseDeck, serializeDeck, validateImportedDeck } from "./decks";
import { downloadFile } from "./diagram";
export function DeckView({
  selected,
  decks,
  comparisonDecks = decks,
  showListUsage = true,
  cards,
  sectionHref,
  sources,
  findings,
  evidenceNotes,
  onCard,
  onDeck,
}: {
  selected: Deck | null;
  decks: Deck[];
  comparisonDecks?: Deck[];
  showListUsage?: boolean;
  cards: Card[];
  sectionHref: (section: string) => string;
  sources: Source[];
  findings: Finding[];
  evidenceNotes: string[];
  onCard: (card: Card) => void;
  onDeck: (deck: Deck) => void;
}) {

  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [compare, setCompare] = useState("");
  const counts = useMemo(
    () =>
      new Map(
        (selected?.main ?? [])
          .concat(selected?.extra ?? [], selected?.side ?? [])
          .map((id) => [
            id,
            (selected?.main ?? [])
              .concat(selected?.extra ?? [], selected?.side ?? [])
              .filter((x) => x === id).length,
          ]),
      ),
    [selected],
  );
  const other = comparisonDecks.find((d) => d.id === compare);
  const comparison = new Map<number, number>();
  for (const id of [
    ...(other?.main ?? []),
    ...(other?.extra ?? []),
    ...(other?.side ?? []),
  ])
    comparison.set(id, (comparison.get(id) ?? 0) + 1);
  return (
    <div className="deck-workspace">
      {!selected ? <p>No reference lists for this playbook selection. Import a deck below.</p> : <>
      <div className="deck-picker">
        <label>
          Reference list
          <select
            aria-label="Reference list"
            value={selected?.id ?? ""}
            onChange={(e) => {
              const deck = decks.find((d) => d.id === e.target.value);
              if (deck) onDeck(deck);
            }}
          >
            {decks.map((deck) => (
              <option key={deck.id} value={deck.id}>
                {deck.title}
              </option>
            ))}
            {selected?.id === "imported" && (
              <option value="imported">Imported deck</option>
            )}
          </select>
        </label>
        <label>
          Compare against
          <select value={compare} onChange={(e) => setCompare(e.target.value)}>
            <option value="">No comparison</option>
            {comparisonDecks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="deck-meta">
        <div>
          <h3>{selected?.title}</h3>
          <p>
            {selected.event ?? (selected.id === 'imported' ? 'User import' : 'Reference example')} {selected?.event_date ?? ""} ·
            TCG Advanced
          </p>
          <p>{selected?.notes}</p>
          <p>
            {selected?.sources?.map((id) => (
              <a key={id} href={sectionHref(`source-${id}`)}>
                {sources.find((s) => s.id === id)?.title}
              </a>
            ))}
          </p>
        </div>
        <div className="deck-exports">
          <button
            onClick={() =>
              downloadFile(
                `${selected?.id ?? "deck"}.ydk`,
                serializeDeck(selected, "ydk"),
                "text/plain",
              )
            }
          >
            Download YDK
          </button>
          <button
            onClick={() => {
              setInput(serializeDeck(selected, "ydke"));
              setError("");
            }}
          >
            Show YDKE
          </button>
        </div>
      </div>
      <details className="legality-findings" open>
        <summary>Restriction checks · not legality certification</summary>
        <p>
          Card availability, section eligibility and full card rulings still
          require verification. A published result is not proof of legality.
        </p>
        <ul>
          {findings
            .filter((f) => f.guide_id == null && f.record_id === selected.id)
            .map((f, i) => (
              <li key={i}>{f.message}</li>
            ))}
          {selected?.id === "imported" &&
            validateImportedDeck(selected, cards).map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
        </ul>
      </details>
      {(["main", "extra", "side"] as const).map((section) => (
        <div key={section} className="deck-section">
          <div className="section-line">
            <h4>{section} Deck</h4>
            <span>{selected?.[section]?.length ?? 0} cards</span>
          </div>
          <div className="deck-grid">
            {[...new Set(selected?.[section] ?? [])].map((id) => {
              const card = cards.find((c) => c.id === id) ?? {
                id,
                name: `Unknown card ${id}`,
                resolution: "unknown" as const,
              };
              return (
                <div key={id} className="deck-card">
                  <span className="quantity">
                    ×{selected?.[section]?.filter((cid) => cid === id).length}
                  </span>
                  <CardTile card={card} onCard={onCard} />
                  {compare && (
                    <span className="copy-diff">
                      All sections: {counts.get(id) ?? 0} /{" "}
                      {comparison.get(id) ?? 0}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {other && (
        <p className="note">
          Comparison uses total copies across all sections; each deck remains a
          separate variant. Cards only in the comparison:{" "}
          {[...comparison.keys()]
            .filter((id) => !counts.has(id))
            .map((id) => cards.find((c) => c.id === id)?.name ?? id)
            .join(", ") || "None"}
          .
        </p>
      )}
      {showListUsage && <details className="usage-report">
        <summary>Card-usage evidence & sample limits</summary>
        <p>
          Each list remains a separate variant sample. User imports and
          unverified reference lists are not tournament usage evidence. No
          pooled meta percentage is shown.
        </p>
        <table>
          <thead>
            <tr>
              <th>Card</th>
              <th>In this list</th>
              <th>Total copies</th>
            </tr>
          </thead>
          <tbody>
            {[...counts].map(([id, n]) => (
              <tr key={id}>
                <td>
                  {cards.find((c) => c.id === id)?.name ?? `Unknown ${id}`}
                </td>
                <td>
                  {selected.sources?.some(
                    (id) =>
                      sources.find((s) => s.id === id)?.kind === "tournament",
                  )
                    ? "1 / 1 sampled list"
                    : "Not tournament evidence"}
                </td>
                <td>{n}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Describes only the selected list, not tournament participation, win
          rate, or a recommendation.{" "}
        </p>
      </details>}
      {evidenceNotes.map((note) => (
        <p key={note}>{note}</p>
      ))}
      </>}
      <div className="import-panel">
        <div>
          <div className="eyebrow">Bring your own list</div>
          <h3>YDK ↔ YDKE</h3>
          <p>
            Preserves Main, Extra, Side and duplicate copies. Nothing is
            uploaded.
          </p>
        </div>
        <div>
          <label htmlFor="deck-input">Paste YDK or YDKE</label>
          <textarea
            id="deck-input"
            rows={5}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="#main… or ydke://…"
          />
          <button
            className="primary"
            onClick={() => {
              try {
                const deck = parseDeck(input);
                onDeck(deck);
                setError("");
              } catch (reason) {
                setError(
                  reason instanceof Error ? reason.message : String(reason),
                );
              }
            }}
          >
            Import deck
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </div>
  );
}
