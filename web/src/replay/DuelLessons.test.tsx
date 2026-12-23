import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DuelLessons } from "./DuelLessons";
import { replay } from "./fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test.each([
  ["unavailable", () => Promise.reject(new TypeError("offline"))],
  [
    "HTML response",
    () =>
      Promise.resolve(
        new Response("<html></html>", {
          headers: { "Content-Type": "text/html" },
        }),
      ),
  ],
  [
    "unsupported API version",
    () =>
      Promise.resolve(
        new Response(JSON.stringify({ version: 2, lessons: [] }), {
          headers: { "Content-Type": "application/json" },
        }),
      ),
  ],
])(
  "%s leaves only static fallback and startup help",
  async (_case, response) => {
    vi.stubGlobal("fetch", vi.fn(response));
    render(<DuelLessons />);
    expect(await screen.findByText(/start the companion/i)).toBeVisible();
    expect(screen.queryByLabelText("Practice card")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Play through handtraps"),
    ).not.toBeInTheDocument();
  },
);

const lesson = {
  id: "lucina-medius",
  title: "Lucina to Theorealized Medius",
  objective: "Resolve Purification’s search to add Theorealized Medius.",
  scope: "Fixed training setup",
  sources: ["data/replays/trif-medius--lucina-to-theorealized-medius.json"],
  hand: [],
  training: "Fixed training openings",
  guideId: null,
  comboId: null,
};
const prompt = {
  id: "prompt-1",
  kind: "select_unselect",
  label: "Select unselect",
  options: [
    { token: "fortuna", label: "Select: Elfnote Fortuna", card: null },
    {
      token: "strelitzia",
      label: "Select: Elfnote Seraphim Strelitzia",
      card: null,
    },
  ],
  constraints: { min: 1, max: 1, ordered: false },
};
const view = {
  sessionId: "session",
  revision: 0,
  lessonId: "lucina-medius",
  mode: "practice",
  state: "guided",
  step: 0,
  total: 10,
  board: { zones: [] },
  chain: [],
  history: [],
  prompt,
  message: "",
};
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });

test("editing a group waits for Confirm and a deviation offers continuation", async () => {
  const confirmRequests: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (path.endsWith("sessions")) return json(view);
      const body = JSON.parse(String(init?.body));
      if (body.action === "confirm") {
        confirmRequests.push(body);
        return json({ ...view, revision: 1, state: "deviation", prompt: null });
      }
      return new Response(null, { status: 204 });
    }),
  );
  render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Select: Elfnote Fortuna" }),
  );
  expect(confirmRequests).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(confirmRequests).toHaveLength(1));
  expect(
    await screen.findByRole("button", { name: "Continue from here" }),
  ).toBeVisible();
});

test("unsupported prompt fails closed instead of offering a guessed answer", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("lessons")
        ? json({ version: 1, lessons: [lesson] })
        : json({ ...view, prompt: { ...prompt, kind: "future_unknown" } }),
    ),
  );
  render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  expect(await screen.findByText(/unsupported/i)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Confirm" }),
  ).not.toBeInTheDocument();
});

test("double clicking Confirm sends only one command while it is pending", async () => {
  const commands: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (String(input).endsWith("sessions")) return json(view);
      const body = JSON.parse(String(init?.body));
      if (body.action === "confirm") {
        commands.push(body);
        return new Promise<Response>(() => {});
      }
      return new Response(null, { status: 204 });
    }),
  );
  render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Select: Elfnote Fortuna" }),
  );
  const confirm = screen.getByRole("button", { name: "Confirm" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(commands).toHaveLength(1);
});

test("a late session response is not rendered after unmount", async () => {
  let resolveSession!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("lessons")
        ? json({ version: 1, lessons: [lesson] })
        : new Promise<Response>((resolve) => {
            resolveSession = resolve;
          }),
    ),
  );
  const rendered = render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  rendered.unmount();
  resolveSession(json(view));
  await waitFor(() =>
    expect(
      screen.queryByText("Select: Elfnote Fortuna"),
    ).not.toBeInTheDocument(),
  );
});

test("null identifiers match only the exact replay source for a guide combo", async () => {
  const other = {
    ...lesson,
    id: "unrelated",
    title: "Unrelated lesson",
    sources: [
      "data/replays/trif-medius--lucina-to-theorealized-medius.json.extra",
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => json({ version: 1, lessons: [lesson, other] })),
  );
  render(
    <DuelLessons
      comboId="lucina-to-theorealized-medius"
      bundle={{
        replays: [
          {
            ...replay,
            guide_id: "trif-medius",
            combo_id: "lucina-to-theorealized-medius",
          },
        ],
      }}
    />,
  );
  expect(
    await screen.findByText("Lucina to Theorealized Medius"),
  ).toBeVisible();
  expect(screen.queryByText("Unrelated lesson")).not.toBeInTheDocument();
});

test("unmount closes an established session", async () => {
  const commands: Array<{
    action: string;
    sessionId: string;
    revision: number;
  }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (String(input).endsWith("sessions")) return json(view);
      commands.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }),
  );
  const rendered = render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  await screen.findByRole("button", { name: "Select: Elfnote Fortuna" });
  rendered.unmount();
  await waitFor(() =>
    expect(commands).toContainEqual({
      action: "close",
      sessionId: "session",
      revision: 0,
    }),
  );
});

test.each([true, false])("pending Watch step closes board inspection and restores focus (trigger survives: %s)", async (survives) => {
  const card = { id: 1, name: "Target A", text: "Effect", position: 1 };
  const board = { zones: [{ side: 0, location: 4, slot: 0, count: 1, cards: [card] }] };
  let resolveStep: (response: Response) => void = () => { throw new Error("Step was not requested"); };
  const commands: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    if (String(input).endsWith("sessions")) return json({ ...view, mode: "watch", state: "watch", prompt: null, board });
    const command = JSON.parse(String(init?.body));
    commands.push(command.action);
    if (command.action === "close") return new Response(null, { status: 204 });
    return new Promise<Response>((resolve) => { resolveStep = resolve; });
  }));
  render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: "Watch" }));
  const step = await screen.findByRole("button", { name: "Step" });
  fireEvent.click(step);
  const trigger = screen.getByRole("button", { name: "Inspect Target A" });
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "Target A" })).toBeVisible();
  await act(async () => resolveStep(json({ ...view, mode: "watch", state: "watch", prompt: null, revision: 1, step: 1, board: survives ? board : { zones: [] } })));
  expect(screen.queryByRole("dialog", { name: "Target A" })).not.toBeInTheDocument();
  expect(survives ? trigger : screen.getByRole("button", { name: "Close session" })).toHaveFocus();
  expect(commands).toEqual(["next"]);
});

test.each([true, false])("new prompt takes focus after pending Confirm with board inspection (trigger survives: %s)", async (survives) => {
  const card = { id: 1, name: "Target A", text: "Effect", position: 1 };
  const board = { zones: [{ side: 0, location: 4, slot: 0, count: 1, cards: [card] }] };
  let resolveConfirm: (response: Response) => void = () => { throw new Error("Confirm was not requested"); };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    if (String(input).endsWith("sessions")) return json({ ...view, board });
    if (JSON.parse(String(init?.body)).action === "close") return new Response(null, { status: 204 });
    return new Promise<Response>((resolve) => { resolveConfirm = resolve; });
  }));
  render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Select unselect" })).toHaveFocus());
  fireEvent.click(screen.getByRole("button", { name: "Select: Elfnote Fortuna" }));
  const confirm = screen.getByRole("button", { name: "Confirm" });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  fireEvent.click(screen.getByRole("button", { name: "Inspect Target A" }));
  expect(screen.getByRole("dialog", { name: "Target A" })).toBeVisible();
  await act(async () => resolveConfirm(json({ ...view, revision: 1, board: survives ? board : { zones: [] }, prompt: { ...prompt, id: "prompt-2", label: "New prompt" } })));
  expect(screen.queryByRole("dialog", { name: "Target A" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "New prompt" })).toHaveFocus();
  expect(screen.getByRole("button", { name: "Select: Elfnote Fortuna" })).toHaveAttribute("aria-pressed", "false");
});

test("a removed prompt dismisses its pending inspection and focuses Close session", async () => {
  const card = { id: 1, name: "Target A", text: "Effect", position: 1 };
  const cardPrompt = { ...prompt, options: [{ token: "target", label: "Select: Target A", card }] };
  let resolveConfirm: (response: Response) => void = () => { throw new Error("Confirm was not requested"); };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    if (String(input).endsWith("sessions")) return json({ ...view, prompt: cardPrompt });
    if (JSON.parse(String(init?.body)).action === "close") return new Response(null, { status: 204 });
    return new Promise<Response>((resolve) => { resolveConfirm = resolve; });
  }));
  render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Select unselect" })).toHaveFocus());
  fireEvent.click(screen.getByRole("button", { name: "Select: Target A" }));
  const confirm = screen.getByRole("button", { name: "Confirm" });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  fireEvent.click(screen.getByRole("button", { name: "Inspect Target A" }));
  expect(screen.getByRole("dialog", { name: "Target A" })).toBeVisible();
  await act(async () => resolveConfirm(json({ ...view, revision: 1, prompt: null })));
  expect(screen.queryByRole("dialog", { name: "Target A" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Close session" })).toHaveFocus();
});

test("a revision with the same prompt preserves its selection", async () => {
  const commands: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    if (String(input).endsWith("sessions")) return json(view);
    const command: unknown = JSON.parse(String(init?.body));
    commands.push(command);
    if ((command as { action: string }).action === "close") return new Response(null, { status: 204 });
    return json({ ...view, revision: 1, message: "Revision accepted" });
  }));
  render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Select unselect" })).toHaveFocus());
  const choice = screen.getByRole("button", { name: "Select: Elfnote Fortuna" });
  await waitFor(() => expect(choice).toBeEnabled());
  fireEvent.click(choice);
  expect(choice).toHaveAttribute("aria-pressed", "true");
  const confirm = screen.getByRole("button", { name: "Confirm" });
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  await waitFor(() => expect(commands).toContainEqual(expect.objectContaining({ action: "confirm", promptId: "prompt-1", picks: ["fortuna"], revision: 0 })));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Revision accepted"));
  expect(choice).toHaveAttribute("aria-pressed", "true");
});

test("inspecting a board card pauses Watch autoplay", async () => {
  const card = { id: 1, name: "Target A", text: "Effect", position: 1 };
  const commands: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    if (String(input).endsWith("sessions")) return json({ ...view, mode: "watch", state: "watch", prompt: null, board: { zones: [{ side: 0, location: 4, slot: 0, count: 1, cards: [card] }] } });
    commands.push(JSON.parse(String(init?.body)).action);
    return new Response(null, { status: 204 });
  }));
  render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: "Watch" }));
  fireEvent.click(await screen.findByRole("button", { name: "Play" }));
  fireEvent.click(screen.getByRole("button", { name: "Inspect Target A" }));
  expect(screen.getByRole("button", { name: "Play" })).toBeVisible();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(commands).toEqual([]);
});

test("pausing Watch prevents any further scheduled next commands", async () => {
  const commands: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (String(input).endsWith("sessions"))
        return json({ ...view, mode: "watch", state: "watch", prompt: null });
      const command = JSON.parse(String(init?.body));
      commands.push(command.action);
      if (command.action === "close")
        return new Response(null, { status: 204 });
      return json({
        ...view,
        mode: "watch",
        state: "watch",
        prompt: null,
        revision: 1,
        step: 1,
      });
    }),
  );
  const rendered = render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: /watch/i }));
  fireEvent.click(await screen.findByRole("button", { name: /^Play$/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Pause$/ }));
  const count = commands.filter((action) => action === "next").length;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(commands.filter((action) => action === "next")).toHaveLength(count);
  rendered.unmount();
});

test("explicit combo ID takes precedence over a conflicting replay source", async () => {
  const explicitMatch = {
    ...lesson,
    id: "explicit",
    title: "Explicit match",
    comboId: "lucina-to-theorealized-medius",
    guideId: "trif-medius",
    sources: ["data/replays/other--other.json"],
  };
  const explicitOther = {
    ...lesson,
    id: "other",
    title: "Explicit other",
    comboId: "other",
    guideId: "trif-medius",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      json({ version: 1, lessons: [explicitMatch, explicitOther] }),
    ),
  );
  render(
    <DuelLessons
      comboId="lucina-to-theorealized-medius"
      bundle={{
        replays: [
          {
            ...replay,
            guide_id: "trif-medius",
            combo_id: "lucina-to-theorealized-medius",
          },
        ],
      }}
    />,
  );
  expect(await screen.findByText("Explicit match")).toBeVisible();
  expect(screen.queryByText("Explicit other")).not.toBeInTheDocument();
});

test("client validates the response for each endpoint and accepts 204 close", async () => {
  const { request } = await import("./duel");
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json({ version: 1, lessons: [lesson] }))
    .mockResolvedValueOnce(json(view))
    .mockResolvedValueOnce(
      json({
        ...view,
        board: {
          zones: [
            { side: 0, location: 4, slot: 0, count: 0, cards: [{ id: 1 }] },
          ],
        },
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  expect(await request("lessons", signal)).toEqual({
    version: 1,
    lessons: [lesson],
  });
  expect(
    await request("sessions", signal, {
      lessonId: lesson.id,
      mode: "practice",
    }),
  ).toEqual(view);
  await expect(
    request("command", signal, {
      sessionId: "session",
      revision: 0,
      action: "next",
    }),
  ).rejects.toThrow(/invalid companion response/i);
  expect(
    await request("command", signal, {
      sessionId: "session",
      revision: 0,
      action: "close",
    }),
  ).toBeNull();
  expect(fetcher.mock.calls.map((call) => call[0])).toEqual([
    "/api/duel/lessons",
    "/api/duel/sessions",
    "/api/duel/command",
    "/api/duel/command",
  ]);
});

test("late session creation is closed after unmount", async () => {
  let resolveSession!: (response: Response) => void;
  const commands: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (String(input).endsWith("sessions"))
        return new Promise<Response>((resolve) => {
          resolveSession = resolve;
        });
      commands.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }),
  );
  const mounted = render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  mounted.unmount();
  resolveSession(json(view));
  await waitFor(() =>
    expect(commands).toContainEqual({
      action: "close",
      sessionId: "session",
      revision: 0,
    }),
  );
});

test("offline help is not shown for a guide with no matching replay", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  render(
    <DuelLessons
      comboId="unrelated"
      guideId="unrelated"
      bundle={{ replays: [] }}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText(/start the companion/i)).not.toBeInTheDocument(),
  );
});

test("unmount closes the known revision before a command returns, exactly once", async () => {
  let resolveCommand!: (response: Response) => void;
  const commands: Array<{ action: string; revision: number }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (String(input).endsWith("sessions")) return json(view);
      const body = JSON.parse(String(init?.body));
      commands.push(body);
      if (body.action === "confirm")
        return new Promise<Response>((resolve) => {
          resolveCommand = resolve;
        });
      return new Response(null, { status: 204 });
    }),
  );
  const mounted = render(<DuelLessons />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Select: Elfnote Fortuna" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  mounted.unmount();
  await waitFor(() =>
    expect(commands).toContainEqual({
      action: "close",
      sessionId: "session",
      revision: 0,
    }),
  );
  await act(async () => {
    resolveCommand(json({ ...view, revision: 1 }));
  });
  expect(commands.filter((command) => command.action === "close")).toHaveLength(
    1,
  );
});

test("persisted page restoration resets the player and ignores a pre-hide response", async () => {
  let resolveCommand!: (response: Response) => void;
  const commands: Array<{
    action: string;
    sessionId: string;
    revision: number;
  }> = [];
  let starts = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (String(input).endsWith("sessions")) {
        starts++;
        return json({ ...view, sessionId: `session-${starts}` });
      }
      const body = JSON.parse(String(init?.body));
      commands.push(body);
      if (body.action === "confirm")
        return new Promise<Response>((resolve) => {
          resolveCommand = resolve;
        });
      return new Response(null, { status: 204 });
    }),
  );
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Select: Elfnote Fortuna" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  expect(commands).toContainEqual({
    action: "close",
    sessionId: "session-1",
    revision: 0,
  });
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await waitFor(() =>
    expect(
      screen.queryByRole("region", { name: "Duel player" }),
    ).not.toBeInTheDocument(),
  );
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  expect(
    await screen.findByRole("button", { name: "Select: Elfnote Fortuna" }),
  ).toBeVisible();
  expect(starts).toBe(2);
  await act(async () => {
    resolveCommand(
      json({
        ...view,
        sessionId: "session-1",
        revision: 1,
        message: "obsolete",
      }),
    );
  });
  expect(
    commands.filter(
      (command) =>
        command.action === "close" && command.sessionId === "session-1",
    ),
  ).toHaveLength(1);
  expect(screen.queryByText("obsolete")).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Select: Elfnote Fortuna" }),
  ).toBeVisible();
});

test("duel requests refuse redirects", async () => {
  const { request } = await import("./duel");
  const fetcher = vi.fn().mockResolvedValue(json({ version: 1, lessons: [] }));
  vi.stubGlobal("fetch", fetcher);
  await request("lessons", new AbortController().signal);
  expect(fetcher.mock.calls[0][1].redirect).toBe("error");
});

test("local HTTP redirect never reaches its destination", async () => {
  const { createServer } = await import("node:http");
  const { request } = await import("./duel");
  let destinationHits = 0;
  const destination = createServer((_req, res) => {
    destinationHits++;
    res.end("unexpected");
  });
  await new Promise<void>((resolve) =>
    destination.listen(0, "127.0.0.1", resolve),
  );
  const target = destination.address();
  if (!target || typeof target === "string")
    throw new Error("No listener address");
  const source = createServer((_req, res) => {
    res.writeHead(302, {
      Location: `http://127.0.0.1:${target.port}/destination`,
    });
    res.end();
  });
  await new Promise<void>((resolve) => source.listen(0, "127.0.0.1", resolve));
  const origin = source.address();
  if (!origin || typeof origin === "string")
    throw new Error("No listener address");
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(`http://127.0.0.1:${origin.port}${String(input)}`, init),
  );
  try {
    await expect(
      request("lessons", new AbortController().signal),
    ).rejects.toThrow();
    expect(destinationHits).toBe(0);
  } finally {
    await Promise.all([
      new Promise<void>((resolve) => source.close(() => resolve())),
      new Promise<void>((resolve) => destination.close(() => resolve())),
    ]);
  }
});

test("leaving while explicit close is pending does not send a duplicate", async () => {
  let resolveClose!: (response: Response) => void;
  const commands: Array<{ action: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (String(input).endsWith("sessions")) return json(view);
      commands.push(JSON.parse(String(init?.body)));
      return new Promise<Response>((resolve) => {
        resolveClose = resolve;
      });
    }),
  );
  const mounted = render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: /practice/i }));
  await screen.findByRole("button", { name: "Select: Elfnote Fortuna" });
  fireEvent.click(screen.getByRole("button", { name: "Close session" }));
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  mounted.unmount();
  expect(commands.filter((command) => command.action === "close")).toHaveLength(
    1,
  );
  resolveClose(new Response(null, { status: 204 }));
});

test("duplicate public targets have distinct selection and inspection controls", async () => {
  const card = { id: 1, name: "Target A", text: "Effect", position: 1 };
  const duplicate = {
    ...view,
    board: {
      zones: [
        { side: 0, location: 4, slot: 0, count: 1, cards: [card] },
        { side: 1, location: 4, slot: 2, count: 1, cards: [card] },
      ],
    },
    prompt: {
      ...prompt,
      options: [
        {
          token: "left",
          label: "Select: Target A — Player Monster zone 1",
          card,
        },
        {
          token: "right",
          label: "Select: Target A — Opponent Monster zone 3",
          card,
        },
      ],
    },
  };
  const commands: Array<{ action: string; picks?: string[] }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("lessons"))
        return json({ version: 1, lessons: [lesson] });
      if (String(input).endsWith("sessions")) return json(duplicate);
      const command = JSON.parse(String(init?.body));
      commands.push(command);
      if (command.action === "close")
        return new Response(null, { status: 204 });
      return json({ ...duplicate, revision: 1 });
    }),
  );
  render(<DuelLessons cards={[{ id: 1, name: "Target A", text: "Old catalog effect" }]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  const boardTrigger = await screen.findByRole("button", { name: "Inspect Target A — Player Monster zone 1" });
  const promptTrigger = screen.getByRole("button", { name: "Inspect Select: Target A — Opponent Monster zone 3" });
  const choice = screen.getByRole("button", { name: "Select: Target A — Opponent Monster zone 3" });
  boardTrigger.focus();
  fireEvent.click(boardTrigger);
  let dialog = screen.getByRole("dialog", { name: "Target A" });
  expect(within(dialog).getAllByText("Effect")).toHaveLength(1);
  expect(within(dialog).getAllByRole("heading", { name: "Target A" })).toHaveLength(1);
  expect(within(dialog).queryByText("Old catalog effect")).not.toBeInTheDocument();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(boardTrigger).toHaveFocus();
  expect(choice).toHaveAttribute("aria-pressed", "false");
  expect(commands).toEqual([]);
  promptTrigger.focus();
  fireEvent.click(promptTrigger);
  dialog = screen.getByRole("dialog", { name: "Target A" });
  expect(within(dialog).getAllByText("Effect")).toHaveLength(1);
  expect(within(dialog).getAllByRole("heading", { name: "Target A" })).toHaveLength(1);
  expect(within(dialog).queryByText("Old catalog effect")).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Close card details" }));
  expect(promptTrigger).toHaveFocus();
  expect(choice).toHaveAttribute("aria-pressed", "false");
  expect(commands).toEqual([]);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Select: Target A — Opponent Monster zone 3",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() =>
    expect(commands).toContainEqual(
      expect.objectContaining({ action: "confirm", picks: ["right"] }),
    ),
  );
});

test.each(["complete", "incompatible"])(
  "Watch %s stops playing and allows recovery",
  async (terminal) => {
    const commands: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith("lessons"))
          return json({ version: 1, lessons: [lesson] });
        if (String(input).endsWith("sessions"))
          return json({ ...view, mode: "watch", state: "watch", prompt: null });
        const command = JSON.parse(String(init?.body));
        commands.push(command.action);
        if (command.action === "close")
          return new Response(null, { status: 204 });
        if (command.action === "restart")
          return json({
            ...view,
            mode: "watch",
            state: "watch",
            prompt: null,
            revision: 2,
          });
        return json({
          ...view,
          mode: "watch",
          state: terminal,
          prompt: null,
          revision: 1,
          step: 1,
        });
      }),
    );
    render(<DuelLessons />);
    fireEvent.click(await screen.findByRole("button", { name: "Watch" }));
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await waitFor(() => expect(commands).toContain("next"), { timeout: 2500 });
    const play = await screen.findByRole("button", { name: "Play" });
    expect(play).toBeDisabled();
    expect(screen.getByRole("button", { name: "Step" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Restart" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Close session" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Play" })).toBeEnabled(),
    );
  },
);

test("delayed Watch start announces loading at the selected lesson and focuses paused Play once ready", async () => {
  let resolveStart!: (response: Response) => void;
  const scroll = vi.fn();
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scroll;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    if (String(input).endsWith("sessions")) return new Promise<Response>(resolve => { resolveStart = resolve; });
    if (JSON.parse(String(init?.body)).action === "next") return json({ ...view, mode: "watch", state: "watch", prompt: null, revision: 1, step: 1 });
    return new Response(null, { status: 204 });
  }));
  try {
    render(<DuelLessons bundle={{ replays: [] }} />);
    const article = (await screen.findByRole("heading", { name: lesson.title })).closest("article")!;
    fireEvent.click(within(article).getByRole("button", { name: "Watch" }));
    expect(within(article).getByRole("status")).toHaveTextContent(/starting.*watch/i);
    await act(async () => { resolveStart(json({ ...view, mode: "watch", state: "watch", prompt: null })); });
    const play = await screen.findByRole("button", { name: "Play" });
    expect(play).toHaveFocus();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: "instant" }));
    expect(screen.getByRole("button", { name: "Step" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Pause" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Step" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Duel player" })).toHaveTextContent("Step 1 of"));
    expect(scroll).toHaveBeenCalledTimes(1);
  } finally { Element.prototype.scrollIntoView = original; }
});

test("starting-card dialog retains focus when a pending Watch start finishes", async () => {
  const card = { id: 42, name: "Opening card", text: "Live effect", position: 0 };
  let resolveStart: (response: Response) => void = () => { throw new Error("Start was not requested"); };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [{ ...lesson, hand: [card] }] });
    if (String(input).endsWith("sessions")) return new Promise<Response>((resolve) => { resolveStart = resolve; });
    return new Response(null, { status: 204 });
  }));
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Watch" }));
  const trigger = screen.getByRole("button", { name: "Inspect Opening card" });
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Opening card" });
  const close = within(dialog).getByRole("button", { name: "Close card details" });
  expect(close).toHaveFocus();
  await act(async () => resolveStart(json({ ...view, mode: "watch", state: "watch", prompt: null })));
  expect(screen.getByRole("dialog", { name: "Opening card" })).toBeVisible();
  expect(close).toHaveFocus();
  fireEvent.keyDown(dialog, { key: "Tab" });
  expect(close).toHaveFocus();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(trigger).toHaveFocus();
});

test("stale source during pending start dismisses starting-card dialog", async () => {
  const card = { id: 42, name: "Opening card", text: "Live effect", position: 0 };
  let resolveStart: (response: Response) => void = () => { throw new Error("Start was not requested"); };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [{ ...lesson, hand: [card] }] });
    return new Promise<Response>((resolve) => { resolveStart = resolve; });
  }));
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Watch" }));
  fireEvent.click(screen.getByRole("button", { name: "Inspect Opening card" }));
  expect(screen.getByRole("dialog", { name: "Opening card" })).toBeVisible();
  await act(async () => resolveStart(new Response(JSON.stringify({ error: "source_changed", message: "Changed" }), { status: 409, headers: { "Content-Type": "application/json" } })));
  expect(screen.queryByRole("dialog", { name: "Opening card" })).not.toBeInTheDocument();
});

test("starting-card dialog survives a pending session close", async () => {
  const card = { id: 42, name: "Opening card", text: "Live effect", position: 0 };
  let resolveClose: (response: Response) => void = () => { throw new Error("Close was not requested"); };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [{ ...lesson, hand: [card] }] });
    if (String(input).endsWith("sessions")) return json(view);
    return new Promise<Response>((resolve) => { resolveClose = resolve; });
  }));
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Select unselect" })).toHaveFocus());
  fireEvent.click(screen.getByRole("button", { name: "Close session" }));
  const trigger = screen.getByRole("button", { name: "Inspect Opening card" });
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Opening card" });
  const close = within(dialog).getByRole("button", { name: "Close card details" });
  await act(async () => resolveClose(new Response(null, { status: 204 })));
  expect(screen.queryByRole("region", { name: "Duel player" })).not.toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "Opening card" })).toBeVisible();
  expect(close).toHaveFocus();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(trigger).toHaveFocus();
});

test("failed Watch startup reports its error at the selected lesson", async () => {
  let rejectStart!: (error: Error) => void;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    if (String(input).endsWith("sessions")) return new Promise<Response>((_resolve, reject) => { rejectStart = reject; });
    return new Response(null, { status: 204 });
  }));
  render(<DuelLessons bundle={{ replays: [] }} />);
  const article = (await screen.findByRole("heading", { name: lesson.title })).closest("article")!;
  fireEvent.click(within(article).getByRole("button", { name: "Watch" }));
  expect(within(article).getByRole("status")).toHaveTextContent(/starting.*watch/i);
  await act(async () => { rejectStart(new Error("unavailable")); });
  expect(within(article).getByRole("alert")).toHaveTextContent(/could not start/i);
  expect(within(article).getByRole("button", { name: "Watch" })).toBeEnabled();
});

test.each(["connected", "disconnected"])("Open guide in the %s state selects only for unmodified activations", async (state) => {
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (state === "disconnected") throw new TypeError("offline");
    return json({ version: 1, lessons: [{ ...lesson, guideId: "g", comboId: "c" }] });
  }));
  const onGuide = vi.fn();
  render(<DuelLessons bundle={{ replays: [replay] }} onGuide={onGuide} />);
  const link = await screen.findByRole("link", { name: "Open guide" });
  expect(screen.getAllByRole("link", { name: "Open guide" })).toHaveLength(1);
  expect(document.querySelectorAll(".duel-lesson")).toHaveLength(state === "connected" ? 1 : 0);
  {
    link.addEventListener("click", event => event.preventDefault());
    for (const modifiers of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      fireEvent.click(link, modifiers);
      expect(onGuide).not.toHaveBeenCalled();
    }
    fireEvent.click(link, { detail: 0 });
    expect(onGuide).toHaveBeenCalledWith("g", "c");
    onGuide.mockClear();
    fireEvent.click(link, { button: 0, detail: 1 });
    expect(onGuide).toHaveBeenCalledWith("g", "c");
    onGuide.mockClear();
  }
});

test("connected catalog renders exactly its three lessons even with matching metadata", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ version: 1, lessons: [lesson, { ...lesson, id: "two" }, { ...lesson, id: "three" }] })));
  render(<DuelLessons bundle={{ replays: [replay] }} />);
  await screen.findAllByText(lesson.title);
  expect(document.querySelectorAll(".duel-lesson")).toHaveLength(3);
});

test.each(["Ignis", "Omega"])("ready catalog identifies %s", async (provider) => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ version: 1, provider, source: "ready", lessons: [{ ...lesson, availability: "ready", context: null }] })));
  render(<DuelLessons bundle={{ replays: [] }} />);
  expect(await screen.findByText(new RegExp(`Card source: ${provider}`))).toBeVisible();
});

test("live status and retry refreshes availability without starting a session", async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(json({ version: 1, source: "busy", provider: "Omega", lessons: [{ ...lesson, availability: "source_unavailable", context: null }] }))
    .mockResolvedValueOnce(json({ version: 1, provider: "Ignis", source: "ready", lessons: [{ ...lesson, availability: "ready", context: { format: "TCG Advanced", date: "2026-01-01", banlist: "January" } }] }));
  vi.stubGlobal("fetch", fetcher);
  render(<DuelLessons bundle={{ replays: [] }} />);
  expect(await screen.findByRole("button", { name: "Practice" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Practice" })).toBeEnabled());
  expect(screen.getByText(/Current legality not verified/i)).toBeVisible();
  expect(await screen.findByText(/Card source: Ignis/)).toBeVisible();
  expect(screen.queryByText(/Card source: Omega/)).toBeNull();
  expect(fetcher.mock.calls.every((call) => !call[1]?.body)).toBe(true);
  expect(screen.queryByText("Watch opening")).not.toBeInTheDocument();
});

test("live changes never replay commands after a stale start", async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).endsWith("lessons")
    ? json({ version: 1, lessons: [lesson] })
    : new Response(JSON.stringify({ error: "source_unavailable", message: "secret" }), { status: 503, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetcher);
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await waitFor(() => expect(fetcher.mock.calls.filter((call) => String(call[0]).endsWith("lessons"))).toHaveLength(2));
  expect(fetcher.mock.calls.filter((call) => String(call[0]).endsWith("sessions"))).toHaveLength(1);
  expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
});

test.each(["Ignis", "Omega"])("%s failure statuses disable starts with actionable recovery", async (provider) => {
  for (const [source, copy] of [["missing", "configured files"], ["unreadable", "supported readable data"], ["busy", "wait"], ["incompatible", "data and setup"]]) {
  vi.stubGlobal("fetch", vi.fn(async () => json({ version: 1, provider, source, lessons: [{ ...lesson, availability: "source_unavailable", context: null }] })));
  render(<DuelLessons bundle={{ replays: [] }} />);
  expect(await screen.findByText(new RegExp(copy, "i"))).toBeVisible();
  expect(screen.getByRole("button", { name: "Watch" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Practice" })).toBeDisabled();
  expect(screen.getByText(new RegExp(`Card source: ${provider}`))).toBeVisible();
  cleanup();
  }
});

test.each(["unknown", "/private/Omega", ["Omega"], null])("invalid provider %j is rejected", async (provider) => {
  const { request } = await import("./duel");
  vi.stubGlobal("fetch", vi.fn(async () => json({ version: 1, provider, lessons: [lesson] })));
  await expect(request("lessons", new AbortController().signal)).rejects.toThrow(/invalid companion response/i);
});

test.each([
  { version: 1, source: "unknown", lessons: [lesson] },
  { version: 1, source: "ready", lessons: [lesson] },
  { version: 1, source: "busy", lessons: [{ ...lesson, availability: "ready", context: null }] },
  { version: 1, lessons: [{ ...lesson, availability: "ready", context: null }] },
])("live malformed extensions fail closed", async (payload) => {
  const { request } = await import("./duel");
  vi.stubGlobal("fetch", vi.fn(async () => json(payload)));
  await expect(request("lessons", new AbortController().signal)).rejects.toThrow(/invalid companion response/i);
});

test("opening cards provide an accessible portrait preview with live text", async () => {
  const publicCard = { id: 42, name: "Opening card", text: "Live effect", position: 0 };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).endsWith("lessons") ? json({ version: 1, lessons: [{ ...lesson, hand: [publicCard] }] }) : json({})));
  render(<DuelLessons bundle={{ replays: [] }} cards={[{ id: 42, name: "Catalog name", text: "Old effect" }]} />);
  const trigger = await screen.findByRole("button", { name: "Inspect Opening card" });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Opening card" });
  expect(within(dialog).getAllByText("Opening card")).toHaveLength(1);
  expect(within(dialog).getAllByRole("heading", { name: "Opening card", level: 3 })).toHaveLength(1);
  expect(within(dialog).getAllByText("Live effect")).toHaveLength(1);
  expect(within(dialog).queryByText("Old effect")).not.toBeInTheDocument();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Opening card" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test("live mixed rows retain independent eligibility", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ version: 1, source: "ready", lessons: [{ ...lesson, availability: "ready", context: null }, { ...lesson, id: "bad", title: "Bad recording", availability: "incompatible", context: null }] })));
  render(<DuelLessons bundle={{ replays: [] }} />);
  const good = (await screen.findByText(lesson.title)).closest("article")!;
  const bad = screen.getByText("Bad recording").closest("article")!;
  expect(within(good).getByRole("button", { name: "Practice" })).toBeEnabled();
  expect(within(bad).getByRole("button", { name: "Practice" })).toBeDisabled();
  expect(within(bad).getByText(/explicit revalidation/i)).toBeVisible();
});

test("live generic HTTP failure is distinct from disconnected startup", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("failed", { status: 503 })));
  render(<DuelLessons bundle={{ replays: [] }} />);
  expect(await screen.findByText(/could not enumerate lessons/i)).toBeVisible();
  expect(screen.queryByText(/start the companion/i)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
});

test("live stale source start disables all lessons until retry", async () => {
  const second = { ...lesson, id: "second", title: "Second lesson" };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).endsWith("lessons") ? json({ version: 1, lessons: [lesson, second] }) : new Response(JSON.stringify({ error: "source_unavailable", message: "private" }), { status: 503, headers: { "Content-Type": "application/json" } })));
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(within((await screen.findByText(lesson.title)).closest("article")!).getByRole("button", { name: "Practice" }));
  await screen.findByRole("button", { name: "Retry" });
  expect(within(screen.getByText("Second lesson").closest("article")!).getByRole("button", { name: "Practice" })).toBeDisabled();
});

test("live changed source stops autoplay and retry never replays the command", async () => {
  const actions: string[] = [];
  let catalogRequests = 0;
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, provider: ++catalogRequests === 1 ? "Omega" : "Ignis", lessons: [lesson] });
    if (String(input).endsWith("sessions")) return json({ ...view, mode: "watch", state: "watch", prompt: null });
    actions.push(JSON.parse(String(init?.body)).action);
    return new Response(JSON.stringify({ error: "source_changed", message: "secret path" }), { status: 409, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Watch" }));
  fireEvent.click(await screen.findByRole("button", { name: "Play" }));
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }, { timeout: 3000 }));
  expect(await screen.findByText(/Card source: Ignis/)).toBeVisible();
  expect(screen.queryByText(/Card source: Omega/)).toBeNull();
  await screen.findByRole("button", { name: "Watch" });
  await new Promise((resolve) => setTimeout(resolve, 1300));
  expect(actions).toEqual(["next"]);
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("lessons")).every(([, init]) => init?.method === "GET")).toBe(true);
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("sessions"))).toHaveLength(1);
  expect(screen.queryByText(/secret path/)).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Duel player" })).not.toBeInTheDocument();
});

test.each([[409, "conflict"], [503, "unavailable"]])("live command %s %s preserves uncertain close without retrying", async (status, code) => {
  const actions: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    if (String(input).endsWith("sessions")) return json(view);
    const action = JSON.parse(String(init?.body)).action;
    actions.push(action);
    if (action === "close") return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ error: code, message: "private" }), { status, headers: { "Content-Type": "application/json" } });
  }));
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  fireEvent.click(await screen.findByRole("button", { name: "Select: Elfnote Fortuna" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  expect(await screen.findByText(/outcome is unknown/i)).toBeVisible();
  expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Close session" }));
  await waitFor(() => expect(actions).toEqual(["confirm", "close"]));
  expect(screen.queryByText(/private/)).not.toBeInTheDocument();
});

test("live illegal choice remains editable without discarding session", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).endsWith("lessons") ? json({ version: 1, lessons: [lesson] }) : String(input).endsWith("sessions") ? json(view) : new Response(JSON.stringify({ error: "illegal", message: "private" }), { status: 422, headers: { "Content-Type": "application/json" } })));
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  fireEvent.click(await screen.findByRole("button", { name: "Select: Elfnote Fortuna" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  expect(await screen.findByText(/choice is not legal/i)).toBeVisible();
  expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled();
});

test.each([[409, "lesson_incompatible"], [409, "source_changed"], [503, "source_unavailable"]])("live start %s %s requires GET recovery", async (status, code) => {
  let posts = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [lesson] });
    posts++;
    return new Response(JSON.stringify({ error: code, message: "secret" }), { status, headers: { "Content-Type": "application/json" } });
  }));
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Practice" }));
  const retry = await screen.findByRole("button", { name: "Retry" });
  expect(screen.getByRole("button", { name: "Practice" })).toBeDisabled();
  fireEvent.click(retry);
  await waitFor(() => expect(screen.getByRole("button", { name: "Practice" })).toBeEnabled());
  expect(posts).toBe(1);
  expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
});

test("live late retry response cannot restore a lesson after unmount", async () => {
  let resolveRetry!: (response: Response) => void;
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async () => {
    calls++;
    if (calls === 1) return json({ version: 1, source: "busy", lessons: [{ ...lesson, availability: "source_unavailable", context: null }] });
    return new Promise<Response>(resolve => { resolveRetry = resolve; });
  }));
  const mounted = render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await waitFor(() => expect(calls).toBe(2));
  mounted.unmount();
  await act(async () => resolveRetry(json({ version: 1, lessons: [lesson] })));
  expect(screen.queryByText(lesson.title)).not.toBeInTheDocument();
});

test.each([
  ["guide", { guideId: null, comboId: "lucina-to-theorealized-medius" }, { guideId: "trif-medius" }],
  ["combo", { guideId: "trif-medius", comboId: null }, { comboId: "lucina-to-theorealized-medius" }],
])("partial %s identifier matches the missing filter through replay metadata", async (_label, ids, filter) => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ version: 1, lessons: [{ ...lesson, ...ids }] })));
  render(<DuelLessons {...filter} bundle={{ replays: [{ ...replay, guide_id: "trif-medius", combo_id: "lucina-to-theorealized-medius" }] }} />);
  expect(await screen.findByText(lesson.title)).toBeVisible();
});

test("Open guide shares the wrapping action row with accessible play controls", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ version: 1, lessons: [lesson] })));
  render(<DuelLessons bundle={{ replays: [{ ...replay, guide_id: "trif-medius", combo_id: "lucina-to-theorealized-medius" }] }} />);
  const article = (await screen.findByText(lesson.title)).closest("article")!;
  const actions = within(article).getByRole("link", { name: "Open guide" }).closest<HTMLElement>(".duel-actions");
  expect(actions).not.toBeNull();
  expect(within(actions!).getByRole("button", { name: "Watch" })).toBeEnabled();
  expect(within(actions!).getByRole("button", { name: "Practice" })).toBeEnabled();
});

test("partial identifiers search all compatible replay metadata for the requested combo", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ version: 1, lessons: [{ ...lesson, guideId: "trif-medius", comboId: null }] })));
  render(<DuelLessons comboId="lucina-to-theorealized-medius" bundle={{ replays: [{ ...replay, id: "other", guide_id: "trif-medius", combo_id: "other" }, { ...replay, guide_id: "trif-medius", combo_id: "lucina-to-theorealized-medius" }] }} />);
  expect(await screen.findByText(lesson.title)).toBeVisible();
});

test("source change during Watch closes opening preview and focuses Retry", async () => {
  const card = { id: 42, name: "Opening card", text: "Stale live text", position: 0 };
  let resolveCommand!: (response: Response) => void;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("lessons")) return json({ version: 1, lessons: [{ ...lesson, hand: [card] }] });
    if (String(input).endsWith("sessions")) return json({ ...view, mode: "watch", state: "watch", prompt: null });
    return new Promise<Response>(resolve => { resolveCommand = resolve; });
  }));
  render(<DuelLessons bundle={{ replays: [] }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Watch" }));
  fireEvent.click(await screen.findByRole("button", { name: "Step" }));
  fireEvent.click(screen.getByRole("button", { name: "Inspect Opening card" }));
  expect(screen.getByRole("dialog", { name: "Opening card" })).toBeVisible();
  await act(async () => resolveCommand(new Response(JSON.stringify({ error: "source_changed", message: "secret" }), { status: 409, headers: { "Content-Type": "application/json" } })));
  expect(screen.queryByRole("dialog", { name: "Opening card" })).not.toBeInTheDocument();
  expect(screen.queryByText("Stale live text")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry" })).toHaveFocus();
});
