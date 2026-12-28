import { useState } from "react";
import type { EditorProps } from "./advanced";
import {
  openingCards,
  type WorkspaceSettings,
  type WorkspacePin,
} from "./workspace";
import type { Fraction, OddsRow } from "./protocol";
import "./advanced.css";

const modes = {
  progressive: "Progressive",
  fast: "Fast only",
  exact: "Exact only",
  opening: "No effect simulation",
};
const key = (r: OddsRow) => r.kind + ":" + r.id;
const fraction = (r: Fraction) => r.numerator + "/" + r.denominator;
export function percent(current?: Fraction, previous?: Fraction) {
  if (!current) return "—";
  const a = BigInt(current.numerator),
    b = BigInt(current.denominator);
  const c = BigInt(previous?.numerator ?? 0),
    d = BigInt(previous?.denominator ?? 1);
  const n = (a * d - b * c) * 100000n,
    den = b * d;
  const result = Number(((n < 0 ? -n : n) + den / 2n) / den) / 1000;
  return (
    (result === 0 ? "" : n < 0 ? "−" : previous ? "+" : "") +
    result.toFixed(3) +
    (previous ? " pp" : "%")
  );
}
const delta = (current: OddsRow, previous: OddsRow) =>
  (current.accuracy === "Exact" && previous.accuracy === "Exact"
    ? ""
    : "Estimated ") + percent(current, previous);
export function accuracy(r: OddsRow, compact = false) {
  if (r.accuracy === "Exact") return "Exact for model";
  if (r.accuracy !== "Bounded" || !r.lower || !r.upper)
    return compact ? "Uncertified estimate" : "Uncertified";
  const interval = percent(r.lower) + "–" + percent(r.upper);
  return compact
    ? "Estimate · " + interval
    : "Certified interval " +
        interval +
        " (" +
        fraction(r.lower) +
        " to " +
        fraction(r.upper) +
        ")";
}
const summary = ({
  settings,
  deckSize,
}: Pick<WorkspacePin, "settings" | "deckSize">) =>
  settings.handSize +
  " of " +
  deckSize +
  " · " +
  modes[settings.mode] +
  " · " +
  (settings.storageTier ?? "Standard") +
  " storage · " +
  (settings.workUnits ?? "default") +
  " work";

export function Results({ workspace, dispatch, calculation }: EditorProps) {
  const { settings, pins, reference, comboIds } = workspace;
  const { status, completion, automaticExact, fastFailure, opening, advanced } =
    calculation;
  const [compare, setCompare] = useState("");
  const [notice, setNotice] = useState("");
  const pin = pins.find((p) => p.id === compare) ?? pins.at(-1);
  const previous = new Map(pin?.rows.map((r) => [key(r), r]));
  const deckSize = openingCards(workspace).reduce(
    (sum, r) => sum + r.copies,
    0,
  );
  const labels: Record<string, string> = { "total:any": "Any combo" };
  for (const group of reference.ComboGroups)
    labels["group:" + group.Id] = "Group · " + group.Name;
  reference.Combos.forEach(
    (c, i) => (labels["combo:" + comboIds[i]] = c.Name || "Combo " + (i + 1)),
  );
  for (const id of workspace.entryOrder) {
    const { card, canonicalId } = workspace.entries[id];
    labels["opening:" + (canonicalId ?? "manual:" + id)] ??= card.Name || id;
  }
  const rows = [
    ...advanced,
    ...opening.filter((r) => Object.hasOwn(labels, key(r))),
  ];
  const ready = status === "complete" && rows.length > 0;
  const diagnostics = [
    fastFailure && "Fast attempt · " + fastFailure,
    automaticExact && "Exact upgrade · " + automaticExact,
  ]
    .filter(Boolean)
    .join(" / ");
  const incomplete =
    completion && completion !== "Success"
      ? completion
      : automaticExact && automaticExact !== "Completed"
        ? automaticExact
        : status === "error" || status === "cancelled"
          ? status
          : undefined;
  const stage =
    status === "preliminary"
      ? "Preliminary · refining"
      : incomplete
        ? "Incomplete · " + incomplete
        : status === "complete"
          ? "Final"
          : "";
  const configure = (settings: Partial<WorkspaceSettings>) =>
    dispatch({ type: "setSettings", settings });
  const report = [
    workspace.deck.title,
    summary({ settings, deckSize }),
    stage,
    diagnostics,
    calculation.message,
    pin && "Compared with " + pin.title + " · " + summary(pin),
    ...rows.map((r) => {
      const baseline = previous.get(key(r));
      return [
        labels[key(r)],
        percent(r),
        fraction(r),
        accuracy(r),
        baseline && delta(r, baseline),
        r.evidence,
      ]
        .filter(Boolean)
        .join(" · ");
    }),
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <section className="adv-results" aria-label="Combo probabilities">
      <label>
        Calculation mode
        <select
          value={settings.mode}
          onChange={(e) =>
            configure({ mode: e.target.value as WorkspaceSettings["mode"] })
          }
        >
          {Object.entries(modes).map(([k, name]) => (
            <option key={k} value={k}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>Work and storage</summary>
        <label>
          Storage tier
          <select
            value={settings.storageTier ?? "Standard"}
            onChange={(e) =>
              configure({
                storageTier: e.target.value as WorkspaceSettings["storageTier"],
              })
            }
          >
            <option>Standard</option>
            <option>High</option>
            <option value="VeryHigh">Very high</option>
          </select>
        </label>
        <label>
          Work units
          <input
            key={settings.workUnits}
            type="number"
            disabled={settings.mode === "exact"}
            min={1}
            max={Number.MAX_SAFE_INTEGER}
            placeholder={
              settings.mode === "progressive" ? "600000000" : "150000000"
            }
            defaultValue={settings.workUnits ?? ""}
            onBlur={(e) => {
              if (!e.target.reportValidity()) {
                e.target.value = String(settings.workUnits ?? "");
                return;
              }
              const workUnits =
                e.target.value === "" ? undefined : Number(e.target.value);
              if (workUnits !== settings.workUnits) configure({ workUnits });
            }}
          />
        </label>
        <small>
          Exact runs and upgrades use unlimited work. Cancel to stop early.
        </small>
      </details>
      {stage && <strong>{stage}</strong>}
      <div className="adv-status">
        {calculation.message && <p>{calculation.message}</p>}
        {status === "error" || status === "cancelled" ? (
          <button onClick={calculation.retry}>Retry calculation</button>
        ) : (
          status !== "blocked" &&
          status !== "complete" && (
            <button onClick={calculation.cancel}>Cancel calculation</button>
          )
        )}
      </div>
      {diagnostics && <small>{diagnostics}</small>}
      {advanced.map((r) => {
        const baseline = previous.get(key(r));
        return (
          <details key={key(r)} className="adv-odds">
            <summary>
              <span>{labels[key(r)] || r.id}</span>{" "}
              <strong>{percent(r)}</strong>
              {baseline && <em>{delta(r, baseline)}</em>}
              <small>{accuracy(r)}</small>
            </summary>
            <small>
              {fraction(r)} · {r.evidence}
            </small>
          </details>
        );
      })}
      {!reference.Combos.some((c) => c.Active !== false) && (
        <small>
          Use Rules to add a combo. Opening odds are always dealt before
          effects.
        </small>
      )}
      {opening.length > 0 && (
        <details>
          <summary>Opening fractions and evidence</summary>
          {rows
            .filter((r) => r.kind === "opening")
            .map((r) => (
              <div className="adv-baseline" key={key(r)}>
                <b>{labels[key(r)]}</b> {percent(r)} · {fraction(r)}
                <small>
                  {accuracy(r)} · {r.evidence}
                </small>
              </div>
            ))}
        </details>
      )}
      {pin && (
        <>
          <label>
            Compare with
            <select value={pin.id} onChange={(e) => setCompare(e.target.value)}>
              {pins.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary>{summary(pin)}</summary>
            {pin.rows.map((r) => {
              const current = rows.find((other) => key(other) === key(r));
              return (
                <div key={key(r)} className="adv-baseline">
                  <b>{pin.labels?.[key(r)] ?? labels[key(r)] ?? r.id}</b>{" "}
                  {percent(r)} · {fraction(r)}
                  <small>{accuracy(r)}</small>
                  {current && r.kind === "opening" && (
                    <em>
                      Now {percent(current)} · {delta(current, r)}
                    </em>
                  )}
                </div>
              );
            })}
            <button
              onClick={() =>
                dispatch({
                  type: "setPins",
                  pins: pins.filter((p) => p.id !== pin.id),
                })
              }
            >
              Remove snapshot
            </button>
          </details>
        </>
      )}
      {ready && incomplete && (
        <small>
          Incomplete results cannot be pinned. Choose Fast only to pin a Fast
          result. <button onClick={calculation.retry}>Retry calculation</button>
        </small>
      )}
      <div className="adv-actions">
        <button
          disabled={!ready || !!incomplete}
          onClick={() => {
            const id = crypto.randomUUID();
            const title =
              "Snapshot " +
              (pins.length + 1) +
              " · " +
              settings.handSize +
              " of " +
              deckSize +
              " · " +
              modes[settings.mode];
            dispatch({
              type: "setPins",
              pins: [...pins, { id, title, rows, settings, deckSize, labels }],
            });
            setCompare(id);
          }}
        >
          Pin snapshot
        </button>
        <button
          disabled={!ready}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(report);
              setNotice("Copied");
            } catch {
              setNotice("Clipboard unavailable. Export a file instead.");
            }
          }}
        >
          Copy results
        </button>
        <button
          disabled={!ready}
          onClick={() => {
            const link = document.createElement("a");
            link.href = URL.createObjectURL(
              new Blob([report], { type: "text/plain" }),
            );
            link.download = "opening-odds.txt";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          }}
        >
          Export results
        </button>
        {notice && <small role="status">{notice}</small>}
      </div>
    </section>
  );
}
