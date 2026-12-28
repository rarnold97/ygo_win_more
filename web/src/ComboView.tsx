import { useEffect, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Branch, Card, Combo, Source, Step } from "./generated/content";
import { CardTile } from "./CardTile";
import { layoutCombo, exportComboSvg, type StepNode } from "./diagram";
import type { Edge } from "@xyflow/react";
import type { MatchResult } from "./matching";

export function branchAvailabilityText(
  branch: Branch,
  conditionalBranchIds: string[] | undefined,
): string {
  const requirements = (branch.requirements ?? [])
    .map((requirement) => requirement.description || `${requirement.count} ${requirement.kind}`)
    .join("; ");
  if (conditionalBranchIds === undefined)
    return `Hand availability unknown${requirements ? ` · Requires: ${requirements}` : ""}`;
  if (conditionalBranchIds.includes(branch.id))
    return `Missing material: ${requirements || "additional branch requirement"}`;
  if (branch.category === "interruption") return "Opponent response required; listed hand material is available";
  return requirements ? `Selected hand meets: ${requirements}` : "No additional hand material listed";
}

function StepCard({ data }: NodeProps<StepNode>) {
  return (
    <div
      className="graph-step"
      data-step-id={data.step.id}
      style={{ height: data.nodeHeight }}
    >
      <Handle type="target" position={Position.Top} />
      <div className="eyebrow">
        {data.step.id} / {data.step.phase}
      </div>
      <strong>{data.step.action}</strong>
      <div className="graph-art">
        {data.cards.slice(0, 2).map((card) => (
          <CardTile key={card.id} card={card} onCard={data.onCard} small />
        ))}
      </div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
const nodeTypes = { step: StepCard };
export function ComboView({
  combo,
  guideId,
  cards,
  sectionHref,
  sources,
  onCard,
  version = "1",
  selectedMatch,
}: {
  guideId: string;
  combo: Combo;
  cards: Card[];
  sectionHref: (section: string) => string;
  sources: Source[];
  onCard?: (card: Card) => void;
  version?: string;
  selectedMatch?: MatchResult;
}) {
  const [mode, setMode] = useState<"graph" | "list">(() =>
    window.innerWidth < 640 ? "list" : "graph",
  );
  const [graph, setGraph] = useState<{ nodes: StepNode[]; edges: Edge[] }>({
    nodes: [],
    edges: [],
  });
  const [phase, setPhase] = useState(() =>
    window.innerWidth < 640
      ? "All phases"
      : (combo.steps[0]?.phase ?? "Engine"),
  );
  const [error, setError] = useState("");
  const key = `practice:${guideId}:${version}:${combo.id}`;
  const [practised, setPractised] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? (guideId === "trif-medius" ? localStorage.getItem(`practice:${version}:${combo.id}`) : null) ?? "[]");
      return Array.isArray(stored)
        ? stored.filter((id: unknown) => typeof id === "string")
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(practised));
    } catch {
      /* Storage can be denied; reading remains available. */
    }
  }, [key, practised]);
  useEffect(() => {
    let active = true;
    layoutCombo(combo)
      .then((layout) => {
        if (active)
          setGraph({
            nodes: layout.nodes.map((n) => ({
              ...n,
              data: {
                ...n.data,
                cards: (n.data.step.cards ?? []).flatMap(
                  (id) => cards.find((c) => c.id === id) ?? [],
                ),
                onCard,
              },
            })),
            edges: layout.edges.map((edge) => {
              const branch = combo.branches?.find((item) => item.id === edge.id);
              return branch
                ? {
                    ...edge,
                    label: `${edge.label} · ${branchAvailabilityText(
                      branch,
                      selectedMatch?.conditionalBranchIds,
                    )}`,
                  }
                : edge;
            }),
          });
      })
      .catch((reason) => setError(String(reason)));
    return () => {
      active = false;
    };
  }, [combo, cards, onCard, selectedMatch]);
  const visible = graph.nodes.filter(
    (n) => phase === "All phases" || n.data.step.phase === phase,
  );
  const visibleIds = new Set(visible.map((n) => n.id));
  const phases = [...new Set(combo.steps.map((s) => s.phase ?? "Engine"))];
  return (
    <article className="combo-workspace">
      <header className="combo-header">
        <div>
          <div className="eyebrow">
            {combo.direction === "second" ? "Going second" : "Going first"} /{" "}
            {combo.review} / {combo.legality}
          </div>
          <h3>{combo.title}</h3>
        </div>
        <button
          onClick={() =>
            exportComboSvg(combo, cards).catch((e) => setError(String(e)))
          }
        >
          Export SVG
        </button>
      </header>
      <div className="route-warning">
        {combo.legality === "current"
          ? "Read all costs, restrictions and branch conditions; source checking is not judge certification."
          : "Historical study only · read the costs, restrictions and branch conditions. Not a certified current-legal line."}
      </div>
      <div className="combo-toolbar">
        <div className="segmented">
          <button
            aria-pressed={mode === "graph"}
            onClick={() => setMode("graph")}
          >
            Card flow
          </button>
          <button
            aria-pressed={mode === "list"}
            onClick={() => {
              setMode("list");
              setPhase("All phases");
            }}
          >
            Step list
          </button>
        </div>
        <label>
          Phase{" "}
          <select
            aria-label="Phase"
            value={phase}
            onChange={(e) => setPhase(e.target.value)}
          >
            <option>All phases</option>
            {phases.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <button
          onClick={() => {
            setPhase("All phases");
            requestAnimationFrame(() => window.print());
          }}
        >
          Print / PDF
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {mode === "graph" ? (
        <div className="flow-frame">
          <ReactFlow
            key={`${combo.id}:${phase}:${graph.nodes.length}`}
            nodes={visible}
            edges={graph.edges.filter(
              (e) => visibleIds.has(e.source) && visibleIds.has(e.target),
            )}
            nodeTypes={nodeTypes}
            onInit={(instance) => {
              const entry = visible[0];
              if (entry) {
                void instance.setCenter(
                  entry.position.x + (entry.width ?? 290) / 2,
                  entry.position.y + (entry.height ?? entry.data.nodeHeight) / 2,
                  { zoom: 1.1 },
                );
              }
            }}
            minZoom={0.05}
            maxZoom={1.5}
            nodesDraggable={false}
            nodesConnectable={false}
            panOnScroll
          >
            <Background color="var(--gunmetal-slate)" gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
          <span className="flow-hint">
            Scroll to pan · pinch to zoom · use fit view ↗
          </span>
        </div>
      ) : null}
      <div className={`step-list ${mode === "graph" ? "print-only" : ""}`}>
        {phases
          .filter((p) => phase === "All phases" || p === phase)
          .map((p) => (
            <details className="phase-group" open key={p}>
              <summary>{p}</summary>
              {combo.steps
                .filter((s) => (s.phase ?? "Engine") === p)
                .map((step: Step) => (
                  <section
                    className="step"
                    key={step.id}
                    data-step-id={step.id}
                  >
                    <div className="step-index">{step.id}</div>
                    <div>
                      <h4>{step.action}</h4>
                      <p>{step.explanation}</p>
                      <div className="inline-cards">
                        {(step.cards ?? [])
                          .slice(0, 4)
                          .map((id) => cards.find((c) => c.id === id))
                          .filter((c): c is Card => !!c)
                          .map((c) => (
                            <CardTile
                              key={c.id}
                              card={c}
                              onCard={onCard}
                              small
                            />
                          ))}
                      </div>
                      {step.zone && <p className="note">Zone: {step.zone}</p>}
                      {(step.locks_added ?? []).map((lock) => (
                        <p className="note" key={lock}>
                          Lock: {lock}
                        </p>
                      ))}
                      {(step.costs ?? []).map((cost) => (
                        <p className="note" key={cost}>
                          Cost: {cost}
                        </p>
                      ))}
                      {(combo.branches ?? [])
                        .filter((b) => b.source === step.id)
                        .map((b) => (
                          <p
                            className={
                              b.category === "interruption"
                                ? "branch-note"
                                : "edge-note"
                            }
                            key={b.id}
                          >
                            {b.condition} → {b.target}
                            <br />
                            <strong>
                              {branchAvailabilityText(
                                b,
                                selectedMatch?.conditionalBranchIds,
                              )}
                            </strong>
                          </p>
                        ))}
                      <label className="practice">
                        <input
                          type="checkbox"
                          aria-label={`Practised ${step.id}`}
                          checked={practised.includes(step.id)}
                          onChange={(e) =>
                            setPractised(
                              e.target.checked
                                ? [...practised, step.id]
                                : practised.filter((id) => id !== step.id),
                            )
                          }
                        />{" "}
                        Practised
                      </label>
                      <span className="step-citation">
                        Source:{" "}
                        {(step.citations ?? []).map((id) => {
                          const s = sources.find((s) => s.id === id);
                          return (
                            <a key={id} href={sectionHref(`source-${id}`)}>
                              {s ? `lines ${s.start_line}–${s.end_line}` : id}
                            </a>
                          );
                        })}
                      </span>
                    </div>
                  </section>
                ))}
            </details>
          ))}
      </div>
      <details className="requirements">
        <summary>Requirements & assumptions</summary>
        <p>
          Starters:{" "}
          {(combo.starters ?? [])
            .map((id) => cards.find((c) => c.id === id)?.name ?? id)
            .join(" + ")}
        </p>
        {(combo.requirements ?? []).map((r, i) => (
          <p key={i}>Additional: {r.description || `${r.count} ${r.kind}`}</p>
        ))}
        <ul>
          {combo.assumptions?.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
        <p>{combo.review_notes}</p>
      </details>
      <div className="outcomes">
        {combo.outcomes.map((outcome) => (
          <details key={outcome.id} open={outcome.id === "main"}>
            <summary>
              {outcome.id === "main"
                ? "Endpoint & how to use it"
                : `Conditional endpoint · ${outcome.step}`}
            </summary>
            <div className="inline-cards">
              {(outcome.board ?? [])
                .map((id) => cards.find((c) => c.id === id))
                .filter((c): c is Card => !!c)
                .map((c) => (
                  <CardTile key={c.id} card={c} onCard={onCard} small />
                ))}
            </div>
            <p>{outcome.usage}</p>
            <h4>Follow-up</h4>
            <p>{outcome.follow_up}</p>
          </details>
        ))}
      </div>
    </article>
  );
}
