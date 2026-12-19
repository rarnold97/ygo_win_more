# Card Glossary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let players consult the full card text and color-coded study notes without losing their place in Practice.

**Architecture:** Use the existing generated dataset and a separate, typed collection of curated notes keyed by passcode. Share the roster selector between the browser and build validation. Use hash navigation and preserve the mounted guide while showing the glossary.

**Tech Stack:** React, TypeScript, CSS, Node, Vitest, Playwright; existing npm and uv tooling only.

**Spec:** `docs/superpowers/specs/2026-12-17-card-glossary-design.md`

## Global Constraints

- Include names containing Elfnote (including Elfnotes), Ars Magna, Medius or Power Patron, case-insensitively, plus every Extra Deck ID across all published decklists. Deduplicate by card ID.
- Keep original text and art from the generated guide, not the opponent handtrap catalogue. Never edit generated content by hand.
- Each populated category starts on its own line. Use colored headings with text labels, not color alone.
- Preserve live Practice state. No changes to replay rules or controls.
- Work from `web/` for npm commands. Do not commit, branch or push without authorization.

## Review Focus

1. A named Extra Deck card in multiple lists appears once and is discoverable by either filter.
2. A new qualifying card with no notes stays readable and fails coverage validation with its ID.
3. A mixed effect retains separate targeting, cost, protection duration and disruption details.
4. Empty filter intersections recover on reset; a category filter never hides related costs.
5. Direct links and Back after a pending search preserve the correct visible view and chain.

---

### Task 1: Roster, notes and validation

**Files:** Create `web/src/glossary.ts`, `web/src/glossaryNotes.ts`, `web/src/glossary.test.ts`, `web/scripts/validate-glossary.mjs`; update `web/package.json` and `docs/content-authoring.md`.

**Interfaces:** Consume generated `Card` and `Deck` types. Export `glossaryRows(cards: Card[], decks: Deck[]): GlossaryRow[]` and `GlossaryRow = { card: Card; groups: string[]; notes?: Notes }`. Use `Notes = Partial<Record<'cost' | 'resource' | 'disruption' | 'continuous' | 'other', string[]>>` and `notesById: Partial<Record<number, Notes>>`. Export the ordered category labels for validation and rendering.

- [ ] **1.** Write `deduplicates overlapping memberships` with an `Elfnotes` card repeated across two Extra Decks: `expect(rows.map(r => r.card.id)).toEqual([id])` and `expect(rows[0].groups).toEqual(['Elfnote', 'Extra Deck'])`. Test mixed case, unrelated Main Deck exclusion, alphabetical order, and `expect(newRow.notes).toBeUndefined()` for an unfamiliar Extra Deck card.
- [ ] **2.** Run `npm test -- --run src/glossary.test.ts`; confirm missing selector failure.
- [ ] **3.** Implement the selector and empty typed notes map. Run the focused tests, then add `validate:glossary` to the build before Vite. Use Node's existing TypeScript stripping pattern and explicit `.ts` imports. Check generated `content.json` against the roster for missing IDs, missing notes, invalid categories or blank bullets. Run `npm run validate:glossary`; confirm missing-card diagnostics.
- [ ] **4.** Author notes from the full original text for every current qualifying ID. Review each against its source for optionality, activation conditions, target vs payment, once-per-turn scope and duration. For ID `62368221` check `expect(notes.cost?.join(' ')).toMatch(/Target/)`, `expect(notes.continuous?.join(' ')).toMatch(/three.*next turn/i)` and verify self-banish is not disruption. Document how to add notes for new cards.
- [ ] **5.** Rerun unit tests and validation. Expect complete coverage of today's 51 cards including 30 unique Extra Deck cards; derive counts from the dataset, not permanent quotas.

### Task 2: Two-column reference and filters

**Files:** Create `web/src/Glossary.tsx`, `web/src/Glossary.test.tsx`; update `web/src/styles.css`.

**Interfaces:** `Glossary({ cards, decks, onCard }: { cards: Card[]; decks: Deck[]; onCard: (card: Card) => void })` consumes Task 1 rows. Reuse the site's card inspection and artwork fallback.

- [ ] **1.** Test `shows full text beside ordered groups`: for `62368221`, `expect(headings).toEqual(['Cost', 'Resource', 'Interruption / Disruption', 'Continuous / Lingering', 'Other'])`. Assert list semantics, no empty groups and `expect(screen.getByText('Summary pending')).toBeVisible()` for a new qualifying card. Test combined search, group and category filters, including a zero-result intersection and reset restoring all rows. Filtering by disruption must retain the Cost heading on mixed cards.
- [ ] **2.** Run `npm test -- --run src/Glossary.test.tsx`; confirm missing component failure.
- [ ] **3.** Render one named article per card, local image, stats, original line breaks and separate heading/list blocks. Style Cost orange, Resource green, Disruption red, Continuous blue and Other purple. Emphasize usage limits. Stack columns per card at narrow widths. Add labeled controls, live result count, empty state and reset.
- [ ] **4.** Rerun the component tests; expect all assertions to pass.

### Task 3: Page navigation and release checks

**Files:** Modify `web/src/App.tsx`; create `web/e2e/glossary.spec.ts`.

**Interfaces:** Use `#glossary` for the dedicated page, existing guide hashes for return destinations and the existing `onCard` dialog callback.

- [ ] **1.** Test `opens the glossary directly` with `await page.goto('/#glossary')` and `await expect(page.getByRole('heading', { name: 'Card Glossary' })).toBeVisible()`. Assert a desktop two-column row, distinct vertical heading positions and no overflow at 390px. Test `returns to pending search`: enter Practice, activate Lucina's search, open Card Glossary, go Back and `await expect(page.getByRole('button', { name: 'Resolve', exact: true })).toBeVisible()`. Confirm sidebar links return to the requested visible section.
- [ ] **2.** Run `REPLAY_TEST_PORT=4187 npm run test:e2e -- glossary.spec.ts`; expect missing glossary navigation.
- [ ] **3.** Add the sidebar link and synchronize the visible view on initial load and hash changes. Keep the guide subtree mounted but hidden from sight and keyboard while consulting the glossary. Restore section scrolling after visibility changes. Keep the shared dialog and skip link functional on both views.
- [ ] **4.** Run `uv run python -m yugioh_tools build` at the repo root, then `npm test -- --run`, `npm run build` and `REPLAY_TEST_PORT=4187 npm run test:e2e` in `web/`. Expect no validation errors or test failures. Review the final diff for unrelated changes and report actual counts.