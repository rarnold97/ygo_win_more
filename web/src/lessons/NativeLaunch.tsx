import { useEffect, useState } from "react";

export type CatalogRow = {
  id: string;
  revision: number;
  title: string;
  ready: boolean;
  reason: string;
  kind?: "guided" | "replay" | "practice" | "study";
  guideId?: string;
  comboId?: string;
  sourceUrl?: string;
  sha256?: string;
  objective?: string;
  provenance?: string;
  steps?: string[];
};

export function NativeLaunch({ row }: { row: CatalogRow }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    setFeedback("");
  }, [row.id, row.revision]);
  async function launch() {
    if (!row.ready || busy) return;
    setBusy(true);
    setFeedback("");
    try {
      const response = await fetch("/api/practice/launch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lessonId: row.id,
          revision: row.revision,
          ...(row.kind === "guided" || row.kind === "replay"
            ? { sha256: row.sha256 }
            : {}),
        }),
      });
      if (!response.ok) {
        const body = await response.json();
        throw Error(body.message || "Could not open in MDPro3.");
      }
      setFeedback("Opening in MDPro3.");
    } catch (error) {
      setFeedback(
        error instanceof Error ? error.message : "Could not open in MDPro3.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="guided-launch">
      <button type="button" disabled={!row.ready || busy} onClick={launch}>
        {busy ? "Opening…" : "Open in MDPro3"}
      </button>
      {!row.ready && <p>{row.reason || "Unavailable"}</p>}
      {feedback && <p role="status">{feedback}</p>}
    </div>
  );
}

export function GuidedLaunch({
  guideId,
  comboId,
}: {
  guideId: string;
  comboId: string;
}) {
  const [rows, setRows] = useState<CatalogRow[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    setError(false);
    fetch("/api/practice", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!Array.isArray(data.lessons)) throw Error();
        setRows(data.lessons);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  const matches =
    rows?.filter(
      (r) =>
        r.kind === "guided" && r.guideId === guideId && r.comboId === comboId,
    ) ?? [];
  return (
    <div>
      {error ? (
        <p>Local playback server unavailable.</p>
      ) : !rows ? (
        <p>Loading playback…</p>
      ) : matches.length ? (
        matches.map((row) => (
          <div key={`${row.id}/${row.revision}`}>
            <h3>{row.title}</h3>
            <NativeLaunch row={row} />
          </div>
        ))
      ) : (
        <p>No guided playback prepared for this route.</p>
      )}
    </div>
  );
}
