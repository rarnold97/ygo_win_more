import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
import type { Card, Deck } from "./generated/content";
import { Glossary } from "./Glossary.tsx";

const cards: Card[] = [
  { id: 62368221, name: "Ars Magna the Corruption and the Purification", text: "First line.\nSecond line.", art: "/generated/art/62368221.jpg", card_type: "Effect Monster", attribute: "DARK", level: 7 },
  { id: 13597785, name: "Elfnote Lucina", text: "Lucina text." },
  { id: 1, name: "New Power Patron", text: "New text." },
];
const decks: Deck[] = [{ id: "deck", extra: [62368221] }];

test("shows full text beside ordered groups and pending summaries", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
  const onCard = vi.fn();
  render(<Glossary cards={cards} decks={decks} onCard={onCard} />);
  const article = screen.getByRole("article", { name: cards[0].name });
  expect(within(article).getByText("First line. Second line.")).toHaveTextContent("First line. Second line.");
  expect(within(article).getByText(/First line/).textContent).toBe("First line.\nSecond line.");
  expect(within(article).getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual([
    "Frequency", "Cost", "Resource", "Interruption / Disruption", "Continuous / Lingering",
  ]);
  for (const heading of within(article).getAllByRole("heading", { level: 4 })) {
    const group = heading.parentElement!;
    expect(within(group).getAllByRole("list")).toHaveLength(1);
    expect(within(group).getAllByRole("listitem").length).toBeGreaterThan(0);
  }
  expect(screen.getByText("Summary pending")).toBeVisible();
  fireEvent.click(within(article).getByRole("button", { name: `View ${cards[0].name}` }));
  expect(onCard).toHaveBeenCalledWith(cards[0]);
  const image = await vi.waitFor(() => {
    const art = article.querySelector(".study-card__art");
    expect(art).toBeInTheDocument();
    return art!;
  });
  expect(image).toHaveAttribute("src", "/generated/art/62368221.jpg");
  fireEvent.error(image);
  expect(article.querySelector(".study-card__art")).not.toBeInTheDocument();
});

test("shows an unannotated Extra Deck card and its original text in a standalone dataset", () => {
  const card: Card = { id: 42, name: "Unannotated Synchro", text: "Original effect text." };
  render(<Glossary cards={[card]} decks={[{ extra: [42] }]} onCard={() => {}} />);
  const article = screen.getByRole("article", { name: card.name });
  expect(within(article).getByText("Original effect text.")).toBeVisible();
  expect(within(article).getByText("Summary pending")).toBeVisible();
});

test("combines filters, keeps related groups, and resets an empty intersection", () => {
  render(<Glossary cards={cards} decks={decks} onCard={() => {}} />);
  fireEvent.change(screen.getByLabelText("Search cards"), { target: { value: "ARS MAGNA" } });
  fireEvent.change(screen.getByLabelText("Group"), { target: { value: "Extra Deck" } });
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "disruption" } });
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(within(screen.getByRole("article")).getByRole("heading", { name: "Cost" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("1 card");
  fireEvent.change(screen.getByLabelText("Group"), { target: { value: "Elfnote" } });
  expect(screen.queryAllByRole("article")).toHaveLength(0);
  expect(screen.getByRole("status")).toHaveTextContent("0 cards");
  expect(screen.getByText(/no cards match/i)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /reset/i }));
  expect(screen.getAllByRole("article")).toHaveLength(3);
  expect(screen.getByLabelText("Search cards")).toHaveValue("");
  expect(screen.getByLabelText("Group")).toHaveValue("all");
  expect(screen.getByLabelText("Category")).toHaveValue("all");
});

test("displays verified monster stat kinds and hides unknown or non-monster stats", () => {
  const statCards: Card[] = [
    { id: 98978921, name: "Link Spider", card_type: "Monster", level: 1, stat_kind: "link" },
    { id: 8165596, name: "Number 90: Galaxy-Eyes Photon Lord", card_type: "Monster", level: 8, stat_kind: "rank" },
    { id: 2, name: "Elfnote Unknown", card_type: "Monster", level: 4 },
    { id: 3, name: "Elfnote Spell", card_type: "Spell", level: 0 },
  ];
  render(<Glossary cards={statCards} decks={[{ extra: [98978921, 8165596] }]} onCard={() => {}} />);
  expect(within(screen.getByRole("article", { name: "Link Spider" })).getByText(/Link-1/)).toBeVisible();
  expect(within(screen.getByRole("article", { name: /Number 90/ })).getByText(/Rank 8/)).toBeVisible();
  expect(within(screen.getByRole("article", { name: "Elfnote Unknown" })).queryByText(/Level 4/)).not.toBeInTheDocument();
  expect(within(screen.getByRole("article", { name: "Elfnote Spell" })).queryByText(/Level 0/)).not.toBeInTheDocument();
});

test("sparse summaries omit empty groups and category filtering excludes nonmatching cards", () => {
  const sparse: Card = { id: 98978921, name: "Link Spider" };
  render(<Glossary cards={[...cards, sparse]} decks={[{ extra: [98978921, 62368221] }]} onCard={() => {}} />);
  const article = screen.getByRole("article", { name: "Link Spider" });
  expect(within(article).getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual(["Frequency", "Resource"]);
  expect(within(article).getAllByRole("list")).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Group"), { target: { value: "Extra Deck" } });
  expect(screen.getAllByRole("article")).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "disruption" } });
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.queryByRole("article", { name: "Link Spider" })).not.toBeInTheDocument();
});

test("frequency is selectable and its legend explains the labels", () => {
  render(<Glossary cards={cards} decks={decks} onCard={() => {}} />);
  expect(screen.getByText(/HOPT: named once per turn across copies/i)).toBeVisible();
  expect(screen.getByText(/use limit counts even if activation is negated/i)).toBeVisible();
  expect(screen.getByText(/SOPT.*per instance/i)).toBeVisible();
  expect(screen.getByText(/Quick Effect.*timing/i)).toBeVisible();
  expect(screen.getByText(/Unrestricted.*no explicit/i)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "frequency" } });
  expect(screen.getAllByRole("article")).toHaveLength(2);
});
