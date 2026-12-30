import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NativeLaunch } from "./NativeLaunch";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
test("launches only on request with the selected revision", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetcher);
  render(
    <NativeLaunch
      row={{
        id: "db-123-m2-g2",
        revision: 3,
        title: "Game",
        ready: true,
        reason: "",
      }}
    />,
  );
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button"));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
    lessonId: "db-123-m2-g2",
    revision: 3,
  });
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Opening in MDPro3",
  );
});

test("shows every guided lesson for the selected guide and combo", async () => {
  const { GuidedLaunch } = await import("./NativeLaunch");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        lessons: [
          {
            id: "main",
            revision: 1,
            title: "Main line",
            ready: true,
            reason: "",
            kind: "guided",
            guideId: "toon",
            comboId: "route",
          },
          {
            id: "ash",
            revision: 1,
            title: "Ash response",
            ready: true,
            reason: "",
            kind: "guided",
            guideId: "toon",
            comboId: "route",
          },
          {
            id: "other",
            revision: 1,
            title: "Other line",
            ready: true,
            reason: "",
            kind: "guided",
            guideId: "other",
            comboId: "route",
          },
        ],
      }),
    }),
  );
  render(<GuidedLaunch guideId="toon" comboId="route" />);
  expect(await screen.findByText("Main line")).toBeTruthy();
  expect(screen.getByText("Ash response")).toBeTruthy();
  expect(screen.queryByText("Other line")).toBeNull();
});

test("sends the catalog digest for guided and replay selections", () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetcher);
  render(
    <NativeLaunch
      row={{
        id: "db-123-m2-g2",
        revision: 2,
        title: "Replay",
        ready: true,
        reason: "",
        kind: "replay",
        sha256: "abc",
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button"));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
    lessonId: "db-123-m2-g2",
    revision: 2,
    sha256: "abc",
  });
});

test("shows busy state and launch failure feedback", async () => {
  let resolve!: (value: unknown) => void;
  const pending = new Promise((value) => {
    resolve = value;
  });
  vi.stubGlobal("fetch", vi.fn().mockReturnValue(pending));
  render(
    <NativeLaunch
      row={{
        id: "practice",
        revision: 1,
        title: "Practice",
        ready: true,
        reason: "",
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Open in MDPro3" }));
  expect(screen.getByRole("button", { name: "Opening…" })).toBeDisabled();
  resolve({ ok: false, json: async () => ({ message: "Player unavailable" }) });
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Player unavailable",
  );
  expect(screen.getByRole("button", { name: "Open in MDPro3" })).toBeEnabled();
});
