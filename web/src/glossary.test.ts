import { expect, test } from "vitest";
import { glossaryRows } from "./glossary";
import type { Card, Deck } from "./generated/content";

const cards: Card[] = [
  { id: 1, name: "Elfnotes Example" },
  { id: 2, name: "unrelated main" },
  { id: 3, name: "aRs mAgNa Example" },
  { id: 4, name: "Alpha unknown" },
  { id: 5, name: "mEDius Example" },
  { id: 6, name: "POWER PATRON Example" },
];
const decks: Deck[] = [
  { main: [2], extra: [1, 4, 1] },
  { extra: [1] },
];

test("deduplicates overlapping memberships", () => {
  const rows = glossaryRows([cards[0]], decks);
  expect(rows.map((r) => r.card.id)).toEqual([1]);
  expect(rows[0].groups).toEqual(["Elfnote", "Extra Deck"]);
});

test("matches engine names case-insensitively, excludes unrelated main cards, and sorts alphabetically", () => {
  const rows = glossaryRows(cards, decks);
  expect(rows.map((r) => r.card.id)).toEqual([4, 3, 1, 5, 6]);
  expect(rows.find((r) => r.card.id === 4)?.notes).toBeUndefined();
});

test("Corruption separates search payment, removal targeting and battle protection", async () => {
  const { notesById } = await import("./glossaryNotes");
  const notes = notesById[62368221]!;
  expect(notes.cost?.join(" ")).toMatch(/Target/);
  expect(notes.continuous?.join(" ")).toMatch(/three.*next turn/i);
  expect(notes.disruption?.join(" ")).not.toMatch(/banish this card/i);
});

test.each([
  [73580471, "disruption", /when.*synchro summoned.*last event.*optionally.*destroy all cards/i],
  [23829452, "continuous", /while.*face-up.*field.*cannot special summon.*extra deck except fusion/i],
  [41739381, "cost", /revival: target.*1000.*gy/i],
  [41739381, "resource", /resolution.*tribute.*another machine.*except this card.*if.*success.*defense/i],
  [97556336, "resource", /resolution.*shuffle.*hand.*face-up field.*if.*success.*revive.*banish.*leaves/i],
  [51669847, "cost", /reveal.*power patron.*extra deck/i],
  [51669847, "resource", /resolution.*banish.*hand.*face-down.*then.*monster.*mentions.*revealed.*name.*outside.*once-per-turn/i],
  [4063756, "disruption", /once per turn.*your main phase.*negate/i],
  [4063756, "continuous", /halve.*atk.*until.*end.*turn/i],
  [5559570, "resource", /if.*success.*return.*summon.*up to one.*each.*hand.*deck.*gy/i],
  [63767246, "resource", /if.*negat.*attach/i],
  [63767246, "disruption", /once per turn.*spell.*negate/i],
  [63767246, "continuous", /gains atk equal to.*destroyed.*original atk/i],
  [70488851, "resource", /destroy.*if.*success.*summon/i],
  [70488851, "continuous", /regardless.*destruction.*5000 atk.*rest.*turn/i],
  [9464441, "disruption", /your main phase.*return.*hand.*bottom.*even if.*no.*return/i],
  [85976588, "resource", /your main phase/i],
  [13597785, "resource", /your main phase/i],
  [59581480, "resource", /your main phase/i],
  [43871165, "disruption", /your main phase/i],
  [42302563, "continuous", /optionally reduce.*all.*level 4 or higher.*both fields/i],
  [42302563, "continuous", /when.*effect resolves.*even if.*summon fails.*rest.*turn.*synchro/i],
  [64491754, "continuous", /when.*effect resolves.*even if.*summon fails.*rest.*turn.*synchro/i],
  [12375297, "continuous", /while.*face-up.*cannot.*extra deck.*synchro/i],
  [90728287, "resource", /banish.*targeted.*ars magna/i],
  [90728287, "disruption", /optionally negate.*other face-up cards.*either field/i],
  [22850702, "continuous", /original attributes.*materials/i],
  [31822037, "resource", /power patron monster in your gy/i],
  [31822037, "resource", /immediately after.*effect resolves.*link summon/i],
  [30983281, "resource", /immediately after.*effect resolves.*synchro summon/i],
  [61775475, "cost", /your.*banished.*gy.*genex/i],
  [8264361, "resource", /your zone.*points to/i],
  [98978921, "resource", /your zone.*points to/i],
  [24092792, "cost", /different original attribute.*monster sent/i],
  [64491754, "resource", /different original attribute.*monster sent/i],
  [10266279, "resource", /except junoldo the shadespirit power patron/i],
  [17473466, "resource", /except nervedo the shadebeast power patron/i],
  [54757758, "cost", /declare.*attribute.*activation/i],
  [37675907, "other", /choose.*increase.*decrease.*activation/i],
  [90875418, "other", /choose.*effect.*activation/i],
  [90875418, "resource", /diactorus.*resolution.*banish this card.*if.*success/i],
  [66122213, "disruption", /if.*success.*destroy.*inflict.*opponent/i],
  [92359409, "disruption", /if.*negat.*succeed.*destroy.*if.*destroy.*1000.*opponent/i],
  [62368221, "cost", /search: banish this card from your hand/i],
  [62368221, "cost", /removal: target spells\/traps.*either field/i],
  [62368221, "continuous", /each power patron link.*you control.*first three.*battle.*end of the next turn/i],
] as const)("card %i %s preserves reviewed printed-text detail", async (id, category, expected) => {
  const { notesById } = await import("./glossaryNotes");
  expect(notesById[id]?.[category]?.join(" ")).toMatch(expected);
});

test("activation costs exclude actions performed during resolution", async () => {
  const { notesById } = await import("./glossaryNotes");
  expect(notesById[41739381]?.cost?.join(" ")).not.toMatch(/tribute/i);
  expect(notesById[97556336]?.cost?.join(" ") ?? "").not.toMatch(/shuffle/i);
  expect(notesById[51669847]?.cost?.join(" ")).not.toMatch(/banish/i);
  expect(notesById[54757758]?.other?.join(" ") ?? "").not.toMatch(/declare/i);
  expect(notesById[90875418]?.cost?.join(" ") ?? "").not.toMatch(/banish/i);
  expect(notesById[90728287]?.disruption?.join(" ")).not.toMatch(/^banish/i);
  expect(notesById[63767246]?.resource?.join(" ")).not.toMatch(/negate that effect/i);
});

test("frequency distinguishes named procedures, per-instance effects, and separate Quick Effects", async () => {
  const { notesById } = await import("./glossaryNotes");
  expect(notesById[13597785]?.frequency).toEqual([
    expect.stringMatching(/^Named summon limit — once per turn this way across copies\.$/i),
    expect.stringMatching(/HOPT.*search/i),
    expect.stringMatching(/HOPT.*Quick Effect.*opponent.*swap/i),
  ]);
  expect(notesById[98978921]?.frequency).toEqual([expect.stringMatching(/SOPT.*summon/i)]);
  expect(notesById[8165596]?.frequency).toEqual([
    expect.stringMatching(/HOPT.*Quick Effect.*negate/i),
    expect.stringMatching(/HOPT.*Quick Effect.*opponent.*search/i),
  ]);
});

test("frequency preserves shared limits, conditional timing and face-up scope", async () => {
  const { notesById } = await import("./glossaryNotes");
  expect(notesById[90728287]?.frequency).toHaveLength(2);
  expect(notesById[90728287]?.frequency?.every((bullet) => /shared/i.test(bullet))).toBe(true);
  expect(notesById[37706769]?.frequency?.[0]).toMatch(/SOPT.*Quick Effect only.*Sanctuary/i);
  expect(notesById[37279096]?.frequency?.[0]).toMatch(/HOPT.*once while.*face-up/i);
  expect(notesById[61775475]?.frequency?.[0]).toMatch(/Attribute.*once per turn to activate/i);
  expect(notesById[70488851]?.frequency?.join(" ")).toMatch(/Unrestricted.*Special Summon/i);
});

test.each([
  [62368221, /while banished.*(?:Xyz or Link).*Special Summoned.*outside.*Damage Step/i],
  [99753860, /while banished.*(?:Synchro or Link).*Special Summoned.*outside.*Damage Step/i],
  [36270527, /while banished.*(?:Fusion or Link).*Special Summoned.*outside.*Damage Step/i],
  [62368221, /Spells\/Traps.*(?:number|count).*Power Patron Link.*control/i],
  [10266279, /Pendulum Zone.*Power Patron or Elfnote.*Special Summoned.*your field.*outside.*Damage Step/i],
  [4063756, /monsters.*points to/i],
  [31822037, /another DARK Fairy.*including this card/i],
  [22125101, /Link Summoned.*Extra Monster Zone/i],
  [22125101, /two monsters.*different original Levels.*simultaneously.*zones.*points to/i],
  [29301450, /Link Summon.*Fusion.*Synchro.*Xyz.*Link.*material/i],
  [5559570, /Main Phase.*center Main Monster Zone/i],
  [56651978, /Normal or Special Summoned.*center Main Monster Zone/i],
  [9464441, /your Main Phase/i],
  [9464441, /opponent.*Spell\/Trap Card or effect.*activation.*WATER monster.*GY/i],
  [27184601, /(?:three|3).*different Monster Types.*your field/i],
  [61775475, /opponent.*monster effect.*activation.*same Attribute.*GY.*each Attribute.*once per turn.*activate/i],
  [63767246, /Spell Card or effect.*activated on the field.*negate.*effect/i],
  [37279096, /your Main Phase.*once while.*face-up/i],
  [85976588, /your Main Phase/i], [13597785, /your Main Phase/i],
  [59581480, /your Main Phase/i], [43871165, /your Main Phase/i],
  [24092792, /reviv.*optional.*negat.*control.*Synchro/i],
  [25661743, /Damage Step.*your Power Patron.*battles.*opponent.*monster/i],
  [90875418, /Power Patron card.*field.*hand/i],
  [90875418, /banished face-up.*outside.*Damage Step.*choose/i],
  [70488851, /Unrestricted.*mandatory.*Special Summon/i],
  [90728287, /field.*negat.*shared/i], [90728287, /GY recovery.*shared/i],
  [53589300, /Creation\(s\).*unverified/i],
  [13597785, /Named summon limit.*once per turn this way across copies/i],
] as const)("card %i retains reviewed frequency condition", async (id, expected) => {
  const { notesById } = await import("./glossaryNotes");
  expect(notesById[id]?.frequency?.join(" ")).toMatch(expected);
});


test.each([85976588, 13597785, 59581480])("card %i distinguishes named summons from activated HOPT effects", async (id) => {
  const { notesById } = await import("./glossaryNotes");
  expect(notesById[id]?.frequency?.[0]).toBe("Named summon limit — once per turn this way across copies.");
  expect(notesById[id]?.frequency?.slice(1).every((entry) => /HOPT/.test(entry))).toBe(true);
});

test("Nerva quotes the printed summon clause without assuming its application", async () => {
  const { notesById } = await import("./glossaryNotes");
  expect(notesById[53589300]?.frequency?.[0]).toContain('You can only Special Summon "Nerva the Power Patron of Creation(s)" once per turn.');
  expect(notesById[53589300]?.frequency?.[0]).toMatch(/application.*unverified/i);
  expect(notesById[53589300]?.other?.join(" ")).not.toMatch(/only one.*Special Summon per turn/i);
});

test.each([
  [63767246, "frequency", /negat.*if.*negat.*attach/i],
  [69946549, "frequency", /Level 2 or higher.*Level 1/i],
  [92359409, "frequency", /mandatory.*your End Phase.*detach.*or destroy/i],
  [17473466, "frequency", /opponent.*monster effect.*response.*Power Patron or Artmage monster effect/i],
  [17473466, "disruption", /response to (?:the activation of )?a Power Patron or Artmage monster effect/i],
] as const)("card %i %s preserves final source wording", async (id, category, expected) => {
  const { notesById } = await import("./glossaryNotes");
  expect(notesById[id]?.[category]?.join(" ")).toMatch(expected);
});
