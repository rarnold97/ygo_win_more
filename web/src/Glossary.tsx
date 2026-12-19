import { useState } from "react";
import type { Card, Deck } from "./generated/content";
import { CardTile } from "./CardTile";
import { glossaryCategories, glossaryRows } from "./glossary.ts";

export function cardStat(card: Card, legacy = false): string | null {
  if (card.card_type !== "Monster" || card.level == null || card.level <= 0) return null;
  if (!card.stat_kind) return legacy ? `Level/Rank ${card.level}` : null;
  return `${card.stat_kind === "link" ? "Link-" : card.stat_kind === "rank" ? "Rank " : "Level "}${card.level}`;
}

export function Glossary({ cards, decks, onCard }: { cards: Card[]; decks: Deck[]; onCard: (card: Card) => void }) {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("all");
  const [category, setCategory] = useState("all");
  const rows = glossaryRows(cards, decks).filter(({ card, groups, notes }) =>
    card.name.toLowerCase().includes(search.trim().toLowerCase()) &&
    (group === "all" || groups.includes(group)) &&
    (category === "all" || glossaryCategories.some(([key]) => key === category && (notes?.[key]?.length ?? 0) > 0)),
  );

  return (
    <section id="glossary" className="glossary" aria-labelledby="glossary-title">
      <div className="section-kicker">CARD REFERENCE</div>
      <h2 id="glossary-title">Card Glossary</h2>
      <p>Read the original card text alongside its study notes.</p>
      <p className="glossary-legend">HOPT: named once per turn across copies; a use limit counts even if activation is negated; an activation limit does not. SOPT: once per turn per instance. Quick Effect: timing, not a usage limit. Unrestricted: no explicit usage cap on the activated effect.</p>
      <div className="glossary-filters">
        <label>Search cards<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name" /></label>
        <label>Group<select value={group} onChange={(event) => setGroup(event.target.value)}>
          <option value="all">All groups</option>
          {["Elfnote", "Ars Magna", "Medius", "Power Patron", "Extra Deck"].map((name) => <option key={name} value={name}>{name}</option>)}
        </select></label>
        <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="all">All categories</option>
          {glossaryCategories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <button type="button" onClick={() => { setSearch(""); setGroup("all"); setCategory("all"); }}>Reset filters</button>
      </div>
      <p className="glossary-count" role="status" aria-live="polite">{rows.length} {rows.length === 1 ? "card" : "cards"}</p>
      {rows.length === 0 && <p>No cards match these filters.</p>}
      <div className="glossary-rows">
        {rows.map(({ card, groups, notes }) => (
          <article className="glossary-row" key={card.id} aria-labelledby={`glossary-card-${card.id}`}>
            <div className="glossary-original">
              <h3 id={`glossary-card-${card.id}`}>{card.name}</h3>
              <div className="glossary-card-details">
                <CardTile card={card} onCard={onCard} small />
                <div>
                  <p className="glossary-meta">{[card.card_type, card.attribute, cardStat(card)].filter(Boolean).join(" · ")}</p>
                  <p className="glossary-meta">{groups.join(" · ")}</p>
                  <p className="glossary-text">{card.text || "Card text unavailable."}</p>
                </div>
              </div>
            </div>
            <div className="glossary-notes">
              {notes ? glossaryCategories.map(([key, label]) => notes[key]?.length ? (
                <section className={`glossary-category glossary-category-${key}`} key={key}>
                  <h4>{label}</h4>
                  <ul>{notes[key].map((point, index) => <li key={index} className={/once per|only one|only once/i.test(point) ? "glossary-limit" : undefined}>{point}</li>)}</ul>
                </section>
              ) : null) : <p>Summary pending</p>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
