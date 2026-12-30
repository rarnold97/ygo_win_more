import { faCalculator } from "@fortawesome/free-solid-svg-icons/faCalculator";
import { faFilm } from "@fortawesome/free-solid-svg-icons/faFilm";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState } from "react";
import type { Card, Guide } from "./generated/content";
import { guideHref } from "./navigation";
import { StudyCard } from "./StudyCard";

export function PlaybookLibrary({
  metaEntry,
  guides,
  cards,
}: {
  metaEntry: React.ReactNode;
  guides: Guide[];
  cards: Card[];
}): React.JSX.Element {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const filtered = guides.filter((guide) =>
    [
      guide.title,
      ...(guide.aliases ?? []),
      ...(guide.variants ?? []).flatMap((variant) => [
        variant.title,
        ...(variant.aliases ?? []),
      ]),
    ].some((term) => term.toLowerCase().includes(needle)),
  );

  return (
    <div className="playbook-library">
      <header className="library-intro">
        <div className="section-kicker">Deck archive / TCG Advanced</div>
        <h1>Playbook library</h1>
        <p>
          Choose a deck to study its gameplan, practice combo lines and compare
          lists.
        </p>
      </header>
      {metaEntry}
      <div className="playbook-grid">
        <a className="catalogue-tile" href="#lesson-library">
          <span className="tile-copy">
            <span className="section-kicker">
              <FontAwesomeIcon icon={faFilm} aria-hidden="true" /> Study desk
            </span>
            <strong>Replays and lessons</strong>
            <small>Search the complete playback catalogue</small>
            <span className="tile-action">Open library ↗</span>
          </span>
        </a>
        <a className="catalogue-tile" href="#calculator" aria-labelledby="calculator-title">
          <span className="tile-copy">
            <span className="section-kicker">
              <FontAwesomeIcon icon={faCalculator} aria-hidden="true" /> Deck tools
            </span>
            <strong id="calculator-title">Hypergeometric Calculator App</strong>
            <small>Test opening hands and combo odds with a guide list or your own deck.</small>
            <span className="tile-action">Open calculator ↗</span>
          </span>
        </a>
      </div>
      <section aria-labelledby="collection-title">
        <div className="collection-heading">
          <h2 id="collection-title">Published playbooks</h2>
          <span role="status">
            {filtered.length} of {guides.length}{" "}
            {guides.length === 1 ? "playbook" : "playbooks"}
          </span>
        </div>
        <label htmlFor="playbook-filter">Filter playbooks</label>
        <div className="library-search">
          <input
            id="playbook-filter"
            type="search"
            placeholder="Deck name, alias or variant"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="button" onClick={() => setQuery("")}>
            Clear
          </button>
        </div>
        {filtered.length ? (
          <div className="playbook-grid">
            {filtered.map((guide) => {
              const ace = cards.find(
                (card) => card.id === guide.hero_cards?.[0],
              );
              return (
                <a
                  className="playbook-tile"
                  key={guide.id}
                  href={guideHref(guide.id, "overview")}
                >
                  <span className="ace-art" aria-hidden="true">
                    {ace ? <StudyCard card={ace} variant="tile" /> : <span>Field notes</span>}
                  </span>
                  <span className="tile-copy">
                    <span className="section-kicker">Deck guide</span>
                    <strong>{guide.title}</strong>
                    <small>{guide.subtitle}</small>
                    <span className="tile-action">Open playbook ↗</span>
                  </span>
                </a>
              );
            })}
          </div>
        ) : (
          <div className="library-empty">
            <h3>No matching playbooks</h3>
            <p>Try another deck name or clear the filter.</p>
          </div>
        )}
      </section>
    </div>
  );
}
