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
        <a className="catalogue-tile" href="#lesson-library">{/* Font Awesome Free film icon, CC BY 4.0: https://fontawesome.com/license/free */}<svg className="catalogue-icon" viewBox="0 0 448 512" aria-hidden="true"><path fill="currentColor" d="M0 96C0 60.7 28.7 32 64 32l320 0c35.3 0 64 28.7 64 64l0 320c0 35.3-28.7 64-64 64L64 480c-35.3 0-64-28.7-64-64L0 96zM48 368l0 32c0 8.8 7.2 16 16 16l32 0c8.8 0 16-7.2 16-16l0-32c0-8.8-7.2-16-16-16l-32 0c-8.8 0-16 7.2-16 16zm304-16c-8.8 0-16 7.2-16 16l0 32c0 8.8 7.2 16 16 16l32 0c8.8 0 16-7.2 16-16l0-32c0-8.8-7.2-16-16-16l-32 0zM48 240l0 32c0 8.8 7.2 16 16 16l32 0c8.8 0 16-7.2 16-16l0-32c0-8.8-7.2-16-16-16l-32 0c-8.8 0-16 7.2-16 16zm304-16c-8.8 0-16 7.2-16 16l0 32c0 8.8 7.2 16 16 16l32 0c8.8 0 16-7.2 16-16l0-32c0-8.8-7.2-16-16-16l-32 0zM48 112l0 32c0 8.8 7.2 16 16 16l32 0c8.8 0 16-7.2 16-16l0-32c0-8.8-7.2-16-16-16L64 96c-8.8 0-16 7.2-16 16zM352 96c-8.8 0-16 7.2-16 16l0 32c0 8.8 7.2 16 16 16l32 0c8.8 0 16-7.2 16-16l0-32c0-8.8-7.2-16-16-16l-32 0z" /></svg><span className="tile-copy"><span className="section-kicker">Study desk</span><strong>Replays and lessons</strong><small>Search the complete playback catalogue</small><span className="tile-action">Open library ↗</span></span></a>
        <a className="catalogue-tile" href="#calculator" aria-labelledby="calculator-title">
          {/* Font Awesome Free calculator icon, CC BY 4.0: https://fontawesome.com/license/free */}
          <svg className="catalogue-icon" data-icon="calculator" viewBox="0 0 384 512" aria-hidden="true">
            <path fill="currentColor" d="M64 0C28.7 0 0 28.7 0 64L0 448c0 35.3 28.7 64 64 64l256 0c35.3 0 64-28.7 64-64l0-384c0-35.3-28.7-64-64-64L64 0zM96 64l192 0c17.7 0 32 14.3 32 32l0 32c0 17.7-14.3 32-32 32L96 160c-17.7 0-32-14.3-32-32l0-32c0-17.7 14.3-32 32-32zm16 168a24 24 0 1 1 -48 0 24 24 0 1 1 48 0zm80 24a24 24 0 1 1 0-48 24 24 0 1 1 0 48zm128-24a24 24 0 1 1 -48 0 24 24 0 1 1 48 0zM88 352a24 24 0 1 1 0-48 24 24 0 1 1 0 48zm128-24a24 24 0 1 1 -48 0 24 24 0 1 1 48 0zm80 24a24 24 0 1 1 0-48 24 24 0 1 1 0 48zM64 424c0-13.3 10.7-24 24-24l112 0c13.3 0 24 10.7 24 24s-10.7 24-24 24L88 448c-13.3 0-24-10.7-24-24zm232-24c13.3 0 24 10.7 24 24s-10.7 24-24 24-24-10.7-24-24 10.7-24 24-24z" />
          </svg>
          <span className="tile-copy">
            <span className="section-kicker">Deck tools</span>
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
