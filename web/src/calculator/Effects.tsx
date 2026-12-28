import { useState } from "react";
import { any, Move, Selector, useDraft, type EditorProps } from "./advanced";
import type { CardSelector, ReferenceCardDefinition } from "./workspace";

type Mode = { Selector: CardSelector; ActivationLimit?: number | null };
type Plan = {
  DrawOperation?: "DangerReveal";
  DrawCount?: number;
  DrawOncePerTurn?: boolean;
  OncePerTurn?: boolean;
  ActivationLimit?: number;
  MinimumHandSize?: number;
  PreDrawDeckRemovalCount?: number;
  PostDrawDeckMillCount?: number;
  PreDrawRemovalCount?: number;
  PostDrawDiscardCount?: number;
  PreDrawSelector?: CardSelector;
  PostDrawSelector?: CardSelector;
  FirstActivationOnly?: boolean;
  BlocksLaterDraws?: boolean;
  Excavation?: { Count: number; RequiresNoPriorEffectDraw: boolean };
  Search?: {
    Selector: CardSelector;
    ObjectiveMetadataOnly: boolean;
    Modes?: Mode[] | null;
  };
  EffectProfile?: {
    Source: string;
    CanonicalCardId?: number;
    Revision?: number;
    Summary?: string;
    Limitations?: string;
    Support?: string;
  };
};
const operation = (card: Plan) =>
  card.Search
    ? "Search"
    : card.Excavation
      ? "Excavation"
      : card.DrawCount !== undefined
        ? "Draw"
        : (card.DrawOperation ?? "None");

export function Effects(props: EditorProps) {
  const { model, update, options, actions, panel, disabled } = useDraft(
    props,
    "effects",
  );
  const { entryOrder, entries, reference } = model;
  const [selected, select] = useState("");
  const id = entryOrder.includes(selected)
    ? selected
    : (entryOrder.find((i) => operation(entries[i].card as Plan) !== "None") ??
      entryOrder[0]);
  if (!id)
    return (
      <p className="calc-hint">
        Add a card or manual entry before editing effects.
      </p>
    );
  const card = entries[id].card;
  const plan = card as Plan;
  const kind = operation(plan);
  const builtin = props.calculation.builtIns.find((c) => c.Id === id);
  const note = props.calculation.notes.find((n) => n.id === id);
  const profile = plan.EffectProfile;
  const custom = {
    Source: "Custom",
    CanonicalCardId:
      profile?.CanonicalCardId ?? card.ExternalCardId ?? undefined,
  };
  const change = (patch: Plan) => {
    Object.assign(card, patch, { EffectProfile: custom });
    update();
  };
  const replace = (next: Plan | ReferenceCardDefinition) => {
    select(id);
    const {
      Id,
      Name,
      Categories,
      ManualMetadataCategoryKeys,
      ExternalCardId,
      Active,
    } = card;
    const { Copies, ...definition } = next as ReferenceCardDefinition;
    entries[id].card = {
      ...definition,
      Id,
      Name,
      Categories,
      ManualMetadataCategoryKeys,
      ExternalCardId,
      Active,
      SimulationEnabled: card.SimulationEnabled,
    } as typeof card;
    update();
  };
  const priority = (reference.DrawActivationPriority ??= {
    Mode: "EncounterOrder",
    CardIds: [],
  });
  const active = entryOrder.filter(
    (i) => operation(entries[i].card as Plan) !== "None",
  );
  const ranked = [
    ...new Set([
      ...priority.CardIds.filter((i) => Object.hasOwn(entries, i)),
      ...active.slice().sort(),
    ]),
  ];
  const search = plan.Search;
  const modes = search?.Modes;
  const configureModes = (next: Mode[]) => {
    if (!search) return;
    const Selector: CardSelector = next.some((m) => m.Selector.Kind === "Any")
      ? any
      : { Kind: "AnyOf", Children: next.map((m) => m.Selector) };
    change({ Search: { ...search, Modes: next, Selector } });
  };
  return (
    <section className="adv">
      <p>
        Draw and reveal resolve before a single excavation, then searches.
        Priority applies within each phase. Disabled effects leave the card in
        your hand.
      </p>
      <fieldset ref={panel} disabled={disabled}>
        <label>
          Effect entry
          <select value={id} onChange={(e) => select(e.target.value)}>
            {entryOrder.map((i, n) => {
              const c = entries[i].card;
              return (
                <option value={i} key={i}>
                  {n + 1} · {c.Name || i} · {operation(c as Plan)}
                  {c.SimulationEnabled === false ? " (off)" : ""}
                </option>
              );
            })}
          </select>
        </label>
        <div className="adv-row">
          <label>
            <input
              type="checkbox"
              checked={card.SimulationEnabled !== false}
              onChange={(e) => {
                card.SimulationEnabled = e.target.checked;
                update();
              }}
            />
            Simulate effect
          </label>
          <strong>
            {profile?.Source === "BuiltIn"
              ? "Built-in · revision " + profile.Revision
              : profile?.Source === "Custom"
                ? "Custom"
                : kind === "None"
                  ? "No plan"
                  : "Saved plan"}
          </strong>
          {builtin &&
            (builtin.EffectProfile as Plan["EffectProfile"])?.Source ===
              "BuiltIn" && (
              <button onClick={() => replace(builtin)}>Restore built-in</button>
            )}
        </div>
        {profile?.Summary && <p>{profile.Summary}</p>}
        {profile?.Limitations && (
          <p className="calc-warning">{profile.Limitations}</p>
        )}
        {note && note.summary !== profile?.Summary && (
          <p>
            Registry · {note.summary} {note.limitations}
          </p>
        )}
        {profile?.Source === "Custom" && (
          <small>
            Custom plans simulate only the operations selected here. Registry
            notes describe the original model.
          </small>
        )}
        <label>
          Operation
          <select
            value={kind}
            onChange={(e) => {
              const op = e.target.value;
              const next: Plan =
                op === "Search"
                  ? {
                      Search: { Selector: any, ObjectiveMetadataOnly: false },
                      OncePerTurn: false,
                    }
                  : op === "Draw"
                    ? { DrawCount: 1 }
                    : op === "DangerReveal"
                      ? {
                          DrawOperation: "DangerReveal",
                          DrawOncePerTurn: false,
                        }
                      : op === "Excavation"
                        ? {
                            Excavation: {
                              Count: 3,
                              RequiresNoPriorEffectDraw: false,
                            },
                            OncePerTurn: true,
                          }
                        : {};
              replace({ ...next, EffectProfile: custom });
            }}
          >
            <option value="None">No operation</option>
            <option value="Draw">Draw</option>
            <option value="DangerReveal">Reveal and randomly discard</option>
            <option value="Excavation">Excavate</option>
            <option value="Search">Search</option>
          </select>
        </label>
        {kind === "DangerReveal" && (
          <p>
            Repeatable Danger! reveal. Discard a random hand card and draw one
            if the discarded identity differs. Other card effects are omitted.
          </p>
        )}
        {plan.Excavation && (
          <div className="adv-row">
            <label>
              Reveal count
              <input
                type="number"
                min={1}
                max={6}
                required
                value={plan.Excavation.Count}
                onChange={(e) =>
                  change({
                    Excavation: {
                      ...plan.Excavation!,
                      Count: Number(e.target.value),
                    },
                  })
                }
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={plan.Excavation.RequiresNoPriorEffectDraw}
                onChange={(e) =>
                  change({
                    Excavation: {
                      ...plan.Excavation!,
                      RequiresNoPriorEffectDraw: e.target.checked,
                    },
                  })
                }
              />
              Require no prior effect draw
            </label>
            <small>
              Choose one card from the revealed pool. At most one excavation
              resolves.
            </small>
          </div>
        )}
        {kind === "Draw" && (
          <div className="adv-row">
            {(
              [
                ["DrawCount", "Draw count", 1, 3],
                ["PreDrawDeckRemovalCount", "Banish before draw", 0, 60],
                ["PostDrawDeckMillCount", "Mill after draw", 0, 60],
              ] as const
            ).map(([field, label, min, max]) => (
              <label key={field}>
                {label}
                <input
                  type="number"
                  min={min}
                  max={max}
                  required
                  value={plan[field] ?? 0}
                  onChange={(e) => change({ [field]: Number(e.target.value) })}
                />
              </label>
            ))}
            {(
              [
                ["FirstActivationOnly", "First draw activation only"],
                ["BlocksLaterDraws", "Block later draws"],
              ] as const
            ).map(([field, label]) => (
              <label key={field}>
                <input
                  type="checkbox"
                  checked={!!plan[field]}
                  onChange={(e) => change({ [field]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
        )}
        {search && (
          <div className="adv-group">
            <h3>Search targets</h3>
            <label>
              <input
                type="checkbox"
                checked={search.ObjectiveMetadataOnly}
                onChange={(e) =>
                  change({
                    Search: {
                      ...search,
                      ObjectiveMetadataOnly: e.target.checked,
                    },
                  })
                }
              />
              Verified metadata only
            </label>
            {modes ? (
              modes.map((m, i) => (
                <div key={i} className="adv-row">
                  <strong>Mode {i + 1}</strong>
                  <Selector
                    value={m.Selector}
                    options={options}
                    onChange={(Selector) =>
                      configureModes(
                        modes.map((v, j) => (i === j ? { ...m, Selector } : v)),
                      )
                    }
                  />
                  <label>
                    Mode limit
                    <input
                      type="number"
                      min={1}
                      max={60}
                      placeholder="Any"
                      value={m.ActivationLimit ?? ""}
                      onChange={(e) =>
                        configureModes(
                          modes.map((v, j) =>
                            i === j
                              ? {
                                  ...m,
                                  ActivationLimit: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                }
                              : v,
                          ),
                        )
                      }
                    />
                  </label>
                  <button
                    onClick={() =>
                      modes.length === 1
                        ? change({
                            Search: {
                              ...search,
                              Modes: undefined,
                              Selector: m.Selector,
                            },
                          })
                        : configureModes(modes.filter((_, j) => j !== i))
                    }
                  >
                    Remove mode
                  </button>
                </div>
              ))
            ) : (
              <Selector
                options={options}
                value={search.Selector}
                onChange={(Selector) =>
                  change({ Search: { ...search, Selector } })
                }
              />
            )}
            <button
              disabled={modes?.length === 8}
              onClick={() =>
                configureModes([
                  ...(modes ?? [{ Selector: search.Selector }]),
                  { Selector: any, ActivationLimit: 1 },
                ])
              }
            >
              Add search mode
            </button>
          </div>
        )}
        {(kind === "Draw" || kind === "Search") && (
          <>
            <div className="adv-row">
              <label>
                <input
                  type="checkbox"
                  disabled={!!plan.ActivationLimit}
                  checked={
                    plan.ActivationLimit
                      ? plan.ActivationLimit === 1
                      : search
                        ? !!plan.OncePerTurn
                        : plan.DrawOncePerTurn !== false
                  }
                  onChange={(e) =>
                    change(
                      search
                        ? { OncePerTurn: e.target.checked }
                        : { DrawOncePerTurn: e.target.checked },
                    )
                  }
                />
                Once per turn
              </label>
              <label>
                Activation limit
                <input
                  type="number"
                  placeholder="Default"
                  min={1}
                  max={60}
                  value={plan.ActivationLimit ?? ""}
                  onChange={(e) =>
                    change({
                      ActivationLimit: e.target.value
                        ? Number(e.target.value)
                        : undefined,
                    })
                  }
                />
              </label>
              <label>
                Minimum hand size
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={plan.MinimumHandSize ?? 0}
                  onChange={(e) =>
                    change({ MinimumHandSize: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            {(
              [
                ["PreDrawRemovalCount", "PreDrawSelector", "Hand cost"],
                [
                  "PostDrawDiscardCount",
                  "PostDrawSelector",
                  "Remove after effect",
                ],
              ] as const
            ).map(([field, filter, label]) => (
              <div className="adv-row" key={field}>
                <label>
                  {label}
                  <input
                    type="number"
                    min={0}
                    max={2}
                    value={plan[field] ?? 0}
                    onChange={(e) =>
                      change({
                        [field]: Number(e.target.value),
                        [filter]: Number(e.target.value)
                          ? plan[filter]
                          : undefined,
                      })
                    }
                  />
                </label>
                {!!plan[field] && (
                  <Selector
                    options={options}
                    value={plan[filter] ?? any}
                    onChange={(selector) => change({ [filter]: selector })}
                  />
                )}
              </div>
            ))}
            <small>
              Ineligible costs prevent activation. A failed mandatory removal
              loses the branch.
            </small>
          </>
        )}
        <div className="adv-group">
          <label>
            Activation priority
            <select
              value={priority.Mode}
              onChange={(e) => {
                priority.Mode = e.target.value as typeof priority.Mode;
                priority.CardIds = ranked;
                update();
              }}
            >
              <option value="EncounterOrder">Encounter order</option>
              <option value="CustomPriority">Custom priority</option>
            </select>
          </label>
          {priority.Mode === "CustomPriority" &&
            ranked.map((i, n) => (
              <div key={i} className="adv-row">
                {n + 1} · {entries[i].card.Name}{" "}
                <Move
                  index={n}
                  length={ranked.length}
                  label={entries[i].card.Name ?? i}
                  onMove={(j) => {
                    ranked.splice(j, 0, ...ranked.splice(n, 1));
                    priority.CardIds = ranked;
                    update();
                  }}
                />
              </div>
            ))}
        </div>
      </fieldset>
      {actions}
    </section>
  );
}
