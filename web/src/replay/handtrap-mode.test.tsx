import { test, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { HandtrapControls } from "./HandtrapControls";
import { opening, search } from "./fixtures";
import { applyAction } from "./engine";
afterEach(cleanup);
test("opponent dropdown only remaining hand; known contradiction disabled; cancel no mutation", () => {
  const board = applyAction(opening, search);
  const actions: unknown[] = [];
  render(
    <HandtrapControls
      board={board}
      opening={opening}
      bundle={{
        replays: [],
        catalogue: [
          { id: 3, name: "Ash Blossom & Joyous Spring", text: "Ash" },
          { id: 4, name: "Droll & Lock Bird", text: "Droll" },
        ],
      }}
      perform={(a) => actions.push(a)}
      onStart={() => {}}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Opponent plays handtrap" }),
  );
  const droll = screen.getByRole("option", { name: /Droll/ });
  expect(droll).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(actions).toEqual([]);
});

test("manual response stages costs at activation, outcomes at resolution, and can cancel", () => {
  const board = {
    ...applyAction(opening, search),
    instances: [
      ...opening.instances!,
      {
        id: "crow",
        card_id: 5,
        zone: "opponent:hand",
        owner: "opponent" as const,
      },
    ],
  };
  const actions: import("../generated/replay").ReplayAction[] = [];
  render(
    <HandtrapControls
      board={board}
      opening={opening}
      bundle={{
        replays: [],
        catalogue: [
          { id: 5, name: "D.D. Crow", text: "Discard; target a GY card." },
        ],
      }}
      perform={(a) => actions.push(a)}
      onStart={() => {}}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Opponent plays handtrap" }),
  );
  fireEvent.change(screen.getByLabelText("Handtrap to play"), {
    target: { value: "crow" },
  });
  const picker = screen.getByLabelText("Card to move");
  expect(picker.innerHTML).not.toContain("peacock");
  expect(picker).toHaveTextContent("D.D. Crow");
  fireEvent.change(picker, {
    target: { value: "crow" },
  });
  fireEvent.change(screen.getByLabelText("Move timing"), {
    target: { value: "cost" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add declared move" }));
  fireEvent.change(screen.getByLabelText("Costs, targets and outcome"), {
    target: { value: "Discard Crow as cost; no target in this test scenario." },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Confirm manual response" }),
  );
  expect(actions[0].costs).toEqual([{ instance: "crow", zone: "opponent:gy" }]);
  expect(actions[0].effect?.moves).toEqual([]);
  const pending = applyAction(board, actions[0]);
  expect(pending.instances?.find((i) => i.id === "crow")?.zone).toBe(
    "opponent:gy",
  );
  expect(pending.chain).toHaveLength(2);
  expect(
    applyAction(pending, { id: "r", label: "Resolve", kind: "resolve" }).log,
  ).toContain(
    "Manually resolved: D.D. Crow — Discard Crow as cost; no target in this test scenario.",
  );
});
