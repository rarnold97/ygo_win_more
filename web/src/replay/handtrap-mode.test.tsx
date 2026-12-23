import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { ReplayView } from "./ReplayView";
import { replay } from "./fixtures";

afterEach(cleanup);
test("static Watch does not expose simulated handtrap drills", () => {
  render(<ReplayView replay={replay} cards={[]} bundle={{ replays: [] }} />);
  expect(screen.getByRole("button", { name: "Play" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Play through handtraps" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Opponent plays handtrap" })).not.toBeInTheDocument();
});
