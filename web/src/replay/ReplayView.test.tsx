import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import { afterEach, test, expect, vi } from "vitest";
import { ReplayView } from "./ReplayView";
import { replay } from "./fixtures";
afterEach(cleanup);
test("board zones, inspector and Watch", () => {
  render(
    <ReplayView
      replay={replay}
      cards={[{ id: 1, name: "Lucina", text: "Effect text" }]}
    />,
  );
  expect(screen.getByRole("button", { name: "Play" })).toBeEnabled();
  expect(screen.getAllByTestId("monster-zone")).toHaveLength(12);
  expect(screen.getAllByTestId("spell-zone")).toHaveLength(10);
  fireEvent.click(screen.getByRole("button", { name: "Inspect Lucina" }));
  expect(screen.getByText("Effect text")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Next action" }));
  expect(screen.getByText("Lucina search")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Practice" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Play through handtraps" })).not.toBeInTheDocument();
});
test("hidden cards do not leak identity through markup", () => {
  render(
    <ReplayView
      replay={{
        ...replay,
        opening: {
          ...replay.opening,
          instances: replay.opening.instances!.map((i) =>
            i.card_id === 1 ? { ...i, known: false } : i,
          ),
        },
      }}
      cards={[{ id: 1, name: "SecretName", text: "SecretEffect" }]}
    />,
  );
  expect(document.body.textContent).not.toContain("SecretName");
  expect(document.body.innerHTML).not.toContain("SecretEffect");
});

test("playback waits, advances, pauses and restarts", () => {
  vi.useFakeTimers();
  render(<ReplayView replay={replay} cards={[]} />);
  act(() => vi.advanceTimersByTime(2400));
  expect(screen.getByRole("status")).toHaveTextContent("Opening position");
  fireEvent.click(screen.getByRole("button", { name: /^Play$/ }));
  act(() => vi.advanceTimersByTime(1200));
  expect(screen.getByRole("status")).toHaveTextContent("Search");
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  const paused = screen.getByRole("status").textContent;
  act(() => vi.advanceTimersByTime(2400));
  expect(screen.getByRole("status").textContent).toBe(paused);
  fireEvent.click(screen.getByRole("button", { name: "Restart" }));
  expect(screen.getByRole("status")).toHaveTextContent("Opening position");
  vi.useRealTimers();
});

test("missing Omega image retains a named visible card fallback", () => {
  render(
    <ReplayView
      replay={replay}
      cards={[{ id: 1, name: "Lucina", text: "Effect", art: "/missing.jpg" }]}
    />,
  );
  fireEvent.error(screen.getByRole("img", { name: "Lucina" }));
  expect(screen.queryByRole("img", { name: "Lucina" })).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Inspect Lucina" }),
  ).toHaveTextContent("Lucina");
});

test("Watch rewind clears the inspector when a searched card returns to the Deck", () => {
  render(
    <ReplayView
      replay={replay}
      cards={[{ id: 2, name: "Peacock", text: "Peacock's private text" }]}
    />,
  );
  fireEvent.change(screen.getByLabelText("Seek action"), {
    target: { value: "2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Inspect Peacock" }));
  expect(screen.getByText("Peacock's private text")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Previous action" }));
  expect(screen.queryByText("Peacock's private text")).not.toBeInTheDocument();
});
