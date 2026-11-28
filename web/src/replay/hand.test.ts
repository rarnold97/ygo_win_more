import { test, expect } from "vitest";
import { validateHand } from "./hand";
const catalogue = [
  { id: 1, name: "Limited", text: "text", limit: 1 },
  { id: 2, name: "Free", text: "text", limit: 3 },
];
test("enforces five cards and current lower copy limits", () => {
  expect(validateHand([1, 2, 2, 2], catalogue)).toBeNull();
  expect(validateHand([1, 1], catalogue)).toMatch(/copy/);
  expect(validateHand([2, 2, 2, 2], catalogue)).toMatch(/copy/);
  expect(validateHand([1, 2, 2, 2, 1, 2], catalogue)).toMatch(/five/);
  expect(validateHand([99], catalogue)).toMatch(/Unknown/);
});
