import type { ReplayDefinition, ReplayEdge } from "../generated/replay";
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
test("board zones, inspector, Watch and Practice", () => {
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
  fireEvent.click(screen.getByRole("button", { name: "Practice" }));
  expect(
    screen.getByRole("button", { name: /Return to last matched step/ }),
  ).toBeVisible();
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

test("learner can select a card and attempt its authored effect, not just follow next", () => {
  const r: ReplayDefinition = {
    ...replay,
    edges: replay.edges.map((e) => ({
      ...e,
      actions: e.actions.map((a) =>
        a.kind === "activate" ? { ...a, actor: "lucina" } : a,
      ) as ReplayEdge["actions"],
    })),
  };
  render(
    <ReplayView
      replay={r}
      cards={[{ id: 1, name: "Lucina", text: "Effect text" }]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Practice$/ }));
  fireEvent.click(screen.getByText("Experiment / manual board actions"));
  fireEvent.change(screen.getByLabelText("Practice card"), {
    target: {
      value: screen.getByRole<HTMLOptionElement>("option", {
        name: /^Lucina ·/,
      }).value,
    },
  });
  expect(screen.getByRole("button", { name: "Attempt: Search" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Attempt: Search" }));
  expect(screen.getByText("Lucina search")).toBeVisible();
});

test("a learner can select their own set card to flip it back without revealing its name", () => {
  const r: ReplayDefinition = {
    ...replay,
    opening: {
      ...replay.opening,
      instances: replay.opening.instances!.map((i) =>
        i.id === "lucina" ? { ...i, position: "set" } : i,
      ),
    },
  };
  render(
    <ReplayView
      replay={r}
      cards={[{ id: 1, name: "Lucina", text: "Effect text" }]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Practice$/ }));
  fireEvent.click(screen.getByText("Experiment / manual board actions"));
  const option = screen.getByRole("option", { name: /Face-down card/ });
  expect(option).not.toHaveValue("lucina");
  fireEvent.change(screen.getByLabelText("Practice card"), {
    target: { value: (option as HTMLOptionElement).value },
  });
  expect(
    screen.queryByRole("button", { name: /Attempt:/ }),
  ).not.toBeInTheDocument();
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

test("handtrap training waits for explicit Pass at an after-addition window", () => {
  const r: ReplayDefinition = {
    ...replay,
    opening: { ...replay.opening, window: "after-add" },
  };
  render(<ReplayView replay={r} cards={[]} bundle={{ replays: [] }} />);
  fireEvent.click(
    screen.getByRole("button", { name: "Play through handtraps" }),
  );
  expect(
    screen.queryByRole("button", { name: /Try next:/ }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Pass$/ }));
  expect(screen.getByRole("button", { name: /Try next:/ })).toBeVisible();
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

test("Undo clears an inspected card when its flip is undone", () => {
  const r = structuredClone(replay);
  r.opening.instances![0].position = "set";
  render(
    <ReplayView
      replay={r}
      cards={[{ id: 1, name: "Lucina", text: "Lucina's private text" }]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Practice" }));
  fireEvent.click(screen.getByText("Experiment / manual board actions"));
  const option = screen.getByRole<HTMLOptionElement>("option", {
    name: /Face-down card/,
  });
  expect(option.value).not.toContain("lucina");
  fireEvent.change(screen.getByLabelText("Practice card"), {
    target: { value: option.value },
  });
  fireEvent.change(screen.getByLabelText("Destination"), {
    target: { value: "player:m3" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply board edit" }));
  fireEvent.click(screen.getByRole("button", { name: "Inspect Lucina" }));
  fireEvent.click(screen.getByRole("button", { name: "Undo move" }));
  expect(screen.queryByText("Lucina's private text")).not.toBeInTheDocument();
});

test("Return displays the canonical step and does not add an undoable move", () => {
  render(
    <ReplayView
      replay={replay}
      cards={[{ id: 2, name: "Peacock", text: "Effect" }]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Practice" }));
  fireEvent.click(screen.getByRole("button", { name: "Try next: Search" }));
  fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
  expect(screen.getByRole("status")).toHaveTextContent("s1 · Search");
  fireEvent.click(screen.getByText("Experiment / manual board actions"));
  fireEvent.change(screen.getByLabelText("Practice card"), {
    target: {
      value: screen.getByRole<HTMLOptionElement>("option", {
        name: /^Peacock ·/,
      }).value,
    },
  });
  fireEvent.change(screen.getByLabelText("Destination"), {
    target: { value: "player:deck" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply board edit" }));
  fireEvent.click(
    screen.getByRole("button", {
      name: /Return to last matched step: s1 · Search/,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Undo move" }));
  expect(screen.getByText("Lucina search")).toBeVisible();
});

test("Try next never offers Lucina's authored search when she is set", () => {
  const r = structuredClone(replay);
  r.edges[0].actions[0].actor = "lucina";
  r.edges[0].actions[0].conditions = [{ card_id: 1, zone: "player:m" }];
  render(
    <ReplayView
      replay={r}
      cards={[{ id: 1, name: "Lucina", text: "Effect" }]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Practice" }));
  expect(
    screen.getByRole("button", { name: "Try next: Search" }),
  ).toBeEnabled();
  fireEvent.click(screen.getByText("Experiment / manual board actions"));
  fireEvent.change(screen.getByLabelText("Practice card"), {
    target: { value: "lucina" },
  });
  fireEvent.change(screen.getByLabelText("Destination"), {
    target: { value: "player:m3" },
  });
  fireEvent.change(screen.getByLabelText("Position"), {
    target: { value: "set" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply board edit" }));
  expect(
    screen.queryByRole("button", { name: "Try next: Search" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(
    "No documented continuation",
  );
});

test.each([
  ["Ash Blossom & Joyous Spring", 3, false],
  ["Droll & Lock Bird", 4, true],
] as const)(
  "chosen %s can be inspected in the public GY, but not after Undo",
  (name, id, afterAdd) => {
    render(
      <ReplayView
        replay={replay}
        cards={[]}
        bundle={{ catalogue: [{ id, name, text: "Private handtrap effect" }] }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Play through handtraps" }),
    );
    fireEvent.click(screen.getByText("Choose opponent opening hand (0/5)"));
    fireEvent.click(screen.getByRole("button", { name: /limit 3/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Start with chosen hand" }),
    );
    const play = screen.getByRole("button", {
      name: "Opponent plays handtrap",
    });
    expect(play).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Try next: Search" }));
    if (afterAdd)
      fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    fireEvent.click(play);
    fireEvent.change(screen.getByLabelText("Handtrap to play"), {
      target: { value: "opponent-hand-0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add to chain" }));
    fireEvent.click(screen.getByRole("button", { name: "opponent · gy (1)" }));
    fireEvent.click(screen.getByRole("button", { name: `Inspect ${name}` }));
    expect(screen.getByText("Private handtrap effect")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Undo move" }));
    expect(
      screen.queryByText("Private handtrap effect"),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "opponent · hand (1)" }),
    );
    expect(
      screen.getByRole("region", { name: "Pile viewer" }),
    ).toHaveTextContent("Private card");
  },
);

test("Lucina can be inspected in the GY after moving her with Set still selected", () => {
  render(
    <ReplayView
      replay={replay}
      cards={[{ id: 1, name: "Lucina", text: "Lucina effect text" }]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Practice" }));
  fireEvent.click(screen.getByText("Experiment / manual board actions"));
  const apply = screen.getByRole("button", { name: "Apply board edit" });
  const destination = screen.getByLabelText("Destination");
  const position = screen.getByLabelText("Position");
  fireEvent.change(screen.getByLabelText("Practice card"), {
    target: { value: "lucina" },
  });
  fireEvent.change(destination, { target: { value: "player:m3" } });
  fireEvent.change(position, { target: { value: "set" } });
  fireEvent.click(apply);
  expect(
    screen.getByRole("button", { name: "Inspect Face-down card" }),
  ).toBeVisible();
  expect(position).toHaveValue("set");

  fireEvent.change(destination, { target: { value: "player:gy" } });
  expect.soft(position).toHaveValue("faceup");
  expect.soft(position).toBeDisabled();
  fireEvent.click(apply);
  fireEvent.click(screen.getByRole("button", { name: "player · gy (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Inspect Lucina" }));
  expect(screen.getByText("Lucina effect text")).toBeVisible();
});
