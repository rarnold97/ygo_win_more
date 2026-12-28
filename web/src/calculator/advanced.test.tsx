import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Rules } from "./Rules";
import { Effects } from "./Effects";
import { Results } from "./Results";
import { edit, fromDeck, type Edit } from "./workspace";
import type { OddsRow } from "./protocol";
import type { useCalculation } from "./useCalculation";

afterEach(cleanup);
const workspace = fromDeck(
  { title: "Test", main: [1, 2], extra: [], side: [] },
  new Map(),
);
const dispatch = vi.fn<(action: Edit) => void>();
const row: OddsRow = {
  kind: "total",
  id: "any",
  accuracy: "Exact",
  numerator: "1",
  denominator: "3",
  evidence: "Shared cards",
};
const calculation: ReturnType<typeof useCalculation> = {
  workspace,
  advanced: [row],
  opening: [],
  status: "complete",
  message: "",
  notes: [],
  builtIns: [],
  retry: vi.fn(),
  cancel: vi.fn(),
};
const props = { workspace, dispatch, calculation };
it("stages manual roles, filters, same-card AND and OR without changing the live deck", () => {
  dispatch.mockClear();
  render(<Rules {...props} />);
  fireEvent.click(screen.getByText("Add manual entry"));
  fireEvent.click(screen.getByText("Add category"));
  fireEvent.change(screen.getByLabelText("Category name"), {
    target: { value: "Starter" },
  });
  fireEvent.click(screen.getByText("Add combo"));
  fireEvent.change(screen.getByLabelText("Target"), {
    target: { value: "user:Starter" },
  });
  fireEvent.click(screen.getByText("Same-card AND"));
  fireEvent.click(screen.getByText("Add OR alternative"));
  expect(screen.getAllByLabelText("Minimum")).toHaveLength(2);
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Discard rules"));
  expect(screen.queryByLabelText("Target")).toBeNull();
});
it("keeps cost selectors, modes, removal, excavation restrictions and reveal plans independent", () => {
  dispatch.mockClear();
  render(<Effects {...props} />);
  const choose = (value: string) =>
    fireEvent.change(screen.getByLabelText("Operation"), { target: { value } });
  choose("Search");
  fireEvent.change(screen.getByLabelText("Hand cost"), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByText("Add search mode"));
  expect(screen.getAllByLabelText("Mode limit")).toHaveLength(2);
  choose("Draw");
  expect(screen.getByLabelText("Banish before draw")).toBeTruthy();
  expect(screen.getByLabelText("Mill after draw")).toBeTruthy();
  choose("Excavation");
  expect(screen.getByLabelText("Require no prior effect draw")).toBeTruthy();
  expect(screen.queryByLabelText("Hand cost")).toBeNull();
  choose("DangerReveal");
  expect(screen.queryByLabelText("Once per turn")).toBeNull();
  expect(dispatch).not.toHaveBeenCalled();
});
it("retains immutable fractions, compares like IDs in points and discloses interval and incomplete upgrade", () => {
  dispatch.mockClear();
  const { rerender } = render(<Results {...props} />);
  fireEvent.click(screen.getByText("Pin snapshot"));
  const pinned = edit(workspace, dispatch.mock.calls[0][0]);
  const bounded: OddsRow = {
    ...row,
    accuracy: "Bounded",
    denominator: "2",
    lower: { numerator: "1", denominator: "3" },
    upper: { numerator: "1", denominator: "2" },
  };
  rerender(
    <Results
      {...props}
      workspace={pinned}
      calculation={{
        ...calculation,
        workspace: pinned,
        advanced: [bounded],
        completion: "WorkLimit",
        automaticExact: "WorkLimit",
      }}
    />,
  );
  expect(screen.getByText(/Estimated.*\+16\.667 pp/)).toBeTruthy();
  expect(screen.getByText(/Certified interval/)).toBeTruthy();
  expect(screen.getByText(/Incomplete.*WorkLimit/)).toBeTruthy();
  expect(pinned.pins[0].rows[0].denominator).toBe("3");
  rerender(
    <Results
      {...props}
      calculation={{
        ...calculation,
        status: "preliminary",
        advanced: [bounded],
      }}
    />,
  );
  expect(screen.getByText(/Preliminary/)).toBeTruthy();
  expect((screen.getByText("Pin snapshot") as HTMLButtonElement).disabled).toBe(
    true,
  );
});
it("stores numeric ranges as reference selector definitions and keeps objective checks editable", () => {
  render(<Rules {...props} />);
  fireEvent.click(screen.getByText("Add combo"));
  fireEvent.change(screen.getByLabelText("Target"), {
    target: { value: "numeric" },
  });
  fireEvent.change(screen.getByLabelText("Range minimum"), {
    target: { value: 4 },
  });
  fireEvent.change(screen.getByLabelText("Range maximum"), {
    target: { value: 7 },
  });
  fireEvent.click(screen.getByLabelText("Verified only"));
  expect((screen.getByLabelText("Target") as HTMLSelectElement).value).toBe(
    "metadata:numeric:level:4:7:objective",
  );
});
it("keeps mobile results actionable when work stops or fails", () => {
  const { rerender } = render(
    <Results
      {...props}
      calculation={{
        ...calculation,
        advanced: [],
        status: "error",
        message: "Insufficient work",
        completion: "WorkLimit",
      }}
    />,
  );
  expect(screen.getByText(/Insufficient work/)).toBeTruthy();
  fireEvent.click(screen.getByText("Retry calculation"));
  expect(calculation.retry).toHaveBeenCalledOnce();
  rerender(
    <Results
      {...props}
      calculation={{ ...calculation, advanced: [], status: "advanced" }}
    />,
  );
  fireEvent.click(screen.getByText("Cancel calculation"));
  expect(calculation.cancel).toHaveBeenCalledOnce();
});
it("distinguishes snapshot labels, evidence and negative changes for opening cards", () => {
  const opening: OddsRow = {
    ...row,
    kind: "opening",
    id: "1",
    numerator: "1",
    denominator: "2",
  };
  const saved = edit(workspace, {
    type: "setPins",
    pins: [
      {
        settings: workspace.settings,
        deckSize: 2,
        rows: [opening],
        labels: { "opening:1": "Old name" },
        id: "old",
        title: "Before",
      },
    ],
  });
  render(
    <Results
      {...props}
      workspace={saved}
      calculation={{
        ...calculation,
        workspace: saved,
        opening: [{ ...opening, denominator: "4" }],
        advanced: [],
      }}
    />,
  );
  expect(screen.getByText("Old name")).toBeTruthy();
  expect(screen.getByText(/−25.000 pp/)).toBeTruthy();
  expect(screen.getByText(/Shared cards/)).toBeTruthy();
});
it("typing a category prefix never transfers another role's assignments", () => {
  render(<Rules {...props} />);
  fireEvent.click(screen.getByText("Add category"));
  fireEvent.change(screen.getByLabelText("Category name"), {
    target: { value: "Draw" },
  });
  fireEvent.change(screen.getByLabelText("Assign category or property"), {
    target: { value: "user:Draw" },
  });
  fireEvent.click(screen.getByText("Add category"));
  const second = screen.getAllByLabelText("Category name")[1];
  fireEvent.change(second, { target: { value: "Draw" } });
  fireEvent.change(second, { target: { value: "Draw target" } });
  expect(screen.getByTitle("Remove Draw")).toBeTruthy();
});
it("clearing a plan stays on the edited card when other effects exist", () => {
  const entries = Object.fromEntries(
    workspace.entryOrder.map((id) => [
      id,
      {
        ...workspace.entries[id],
        card: { ...workspace.entries[id].card, DrawCount: 2 },
      },
    ]),
  );
  render(<Effects {...props} workspace={{ ...workspace, entries }} />);
  fireEvent.change(screen.getByLabelText("Operation"), {
    target: { value: "None" },
  });
  expect(
    (screen.getByLabelText("Effect entry") as HTMLSelectElement).value,
  ).toBe(workspace.entryOrder[0]);
});
it.each(["Search", "Restore built-in"])(
  "keeps simulation off when choosing %s",
  (next) => {
    const Id = workspace.entryOrder[0];
    const builtIn = {
      ...workspace.entries[Id].card,
      Copies: 1,
      DrawCount: 2,
      SimulationEnabled: true,
      EffectProfile: { Source: "BuiltIn", Revision: 1 },
    };
    const prepared = edit(workspace, {
      type: "setEntry",
      entryId: Id,
      card: builtIn,
    });
    render(
      <Effects
        {...props}
        workspace={prepared}
        calculation={{
          ...calculation,
          workspace: prepared,
          builtIns: [builtIn],
        }}
      />,
    );
    fireEvent.click(screen.getByLabelText("Simulate effect"));
    if (next === "Search")
      fireEvent.change(screen.getByLabelText("Operation"), {
        target: { value: next },
      });
    else fireEvent.click(screen.getByText(next));
    expect(
      (screen.getByLabelText("Simulate effect") as HTMLInputElement).checked,
    ).toBe(false);
  },
);
it.each(["Bounded", "Uncertified"] as const)(
  "labels a change against a %s pin as estimated",
  (accuracy) => {
    const saved = edit(workspace, {
      type: "setPins",
      pins: [
        {
          settings: workspace.settings,
          deckSize: 2,
          rows: [{ ...row, denominator: "2", accuracy }],
          id: "old",
          title: "Before",
        },
      ],
    });
    render(
      <Results
        {...props}
        workspace={saved}
        calculation={{ ...calculation, workspace: saved }}
      />,
    );
    expect(screen.getByText(/Estimated.*−16\.667 pp/)).toBeTruthy();
  },
);
it("does not pin provisional rows from a failed upgrade as a completed calculation", () => {
  dispatch.mockClear();
  render(
    <Results
      {...props}
      calculation={{
        ...calculation,
        completion: "WorkLimit",
        automaticExact: "WorkLimit",
        advanced: [{ ...row, accuracy: "Uncertified" }],
      }}
    />,
  );
  fireEvent.click(screen.getByText("Pin snapshot"));
  expect(dispatch).not.toHaveBeenCalled();
  expect(screen.getByText(/incomplete results cannot be pinned/i)).toBeTruthy();
  vi.mocked(calculation.retry).mockClear();
  fireEvent.click(screen.getByText("Retry calculation"));
  expect(calculation.retry).toHaveBeenCalledOnce();
});
