import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  toReferenceSession,
  type Workspace,
  type Edit,
  type ReferenceCategory,
  type CardSelector,
} from "./workspace";
import type { useCalculation } from "./useCalculation";
import { workerRequest } from "./workerRequest";
import "./advanced.css";

export type EditorProps = {
  workspace: Workspace;
  dirtyRef?: Ref<string>;
  dispatch: (action: Edit) => void;
  calculation: ReturnType<typeof useCalculation>;
};
type Model = Extract<Edit, { type: "saveModel" }>["model"];
type Mutable<T> = { -readonly [P in keyof T]: Mutable<T[P]> };
export const identity = (c: ReferenceCategory) =>
  c.Source === "Metadata" ? "metadata:" + c.MetadataKey : "user:" + c.Name;
export const any: CardSelector = { Kind: "Any", Categories: [] };
export const property: CardSelector = {
  Kind: "Category",
  Categories: ["metadata:kind:monster"],
};
export const range: CardSelector = {
  Kind: "NumericRange",
  Property: "Level",
  Minimum: 1,
  Maximum: null,
  ObjectiveOnly: false,
};
export function useDraft(
  { workspace, dispatch, calculation, dirtyRef }: EditorProps,
  name: "rules" | "effects",
) {
  const [draft, setDraft] = useState<Model>();
  useImperativeHandle(dirtyRef, () => (draft ? name : ""), [draft, name]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const validation = useRef<AbortController | null>(null);
  const panel = useRef<HTMLFieldSetElement>(null);
  useEffect(() => () => validation.current?.abort(), [workspace.revision]);
  const { entries, entryOrder, copies, reference, comboIds } = workspace;
  // Event handlers edit a detached copy. Only a validated save enters history.
  const model = structuredClone(
    draft ?? { entries, entryOrder, copies, reference, comboIds },
  ) as Mutable<Model>;
  const options = new Map<string, ReferenceCategory>();
  for (const c of [
    ...model.reference.Categories,
    ...model.entryOrder.flatMap((id) => model.entries[id].card.Categories),
    ...(calculation.properties ?? []),
    {
      Source: "Metadata" as const,
      Name: "Monster",
      MetadataKey: "kind:monster",
    },
  ])
    options.set(identity(c), c);
  const update = () => {
    setError("");
    setDraft(model);
  };
  const waiting = entryOrder.some((id) => entries[id].needsPreparation);
  const actions = (
    <div className="adv-actions">
      <button
        className="primary"
        disabled={!draft || saving || waiting}
        onClick={async () => {
          if (panel.current)
            for (const input of panel.current.querySelectorAll("input,select"))
              if (!(input as HTMLInputElement).reportValidity()) return;
          const controller = (validation.current = new AbortController());
          setSaving(true);
          try {
            const pending = toReferenceSession({ ...workspace, ...model });
            const { session } = await workerRequest(
              "prepare",
              { session: { ...pending, HandSize: pending.HandSize || 1 } },
              controller.signal,
            );
            if (controller.signal.aborted) return;
            for (const { Copies, ...card } of session.Cards) {
              const entry = model.entries[card.Id];
              entry.card = {
                ...card,
                Active: entry.card.Active,
              } as typeof entry.card;
            }
            dispatch({
              type: "saveModel",
              revision: workspace.revision,
              model,
            });
            setDraft(undefined);
          } catch (e) {
            if (!controller.signal.aborted)
              setError(e instanceof Error ? e.message : String(e));
          } finally {
            if (!controller.signal.aborted) setSaving(false);
          }
        }}
      >
        Save {name}
      </button>
      <button
        disabled={!draft}
        onClick={() => {
          validation.current?.abort();
          setSaving(false);
          setDraft(undefined);
          setError("");
        }}
      >
        Discard {name}
      </button>
      <small role="status">
        {saving
          ? "Checking model…"
          : waiting
            ? "Preparing card data…"
            : draft
              ? "Unsaved changes"
              : name === "rules"
                ? "Rules saved"
                : "Effects saved"}
      </small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
  return {
    model,
    options,
    update,
    actions,
    panel,
    disabled: saving || waiting,
  };
}

export function Move({
  index,
  length,
  onMove,
  label,
}: {
  index: number;
  length: number;
  onMove: (target: number) => void;
  label: string;
}) {
  return (
    <span className="adv-move">
      <button
        disabled={!index}
        aria-label={"Move " + label + " up"}
        onClick={() => onMove(index - 1)}
      >
        ↑
      </button>
      <button
        disabled={index === length - 1}
        aria-label={"Move " + label + " down"}
        onClick={() => onMove(index + 1)}
      >
        ↓
      </button>
    </span>
  );
}

export function Selector({
  value,
  onChange,
  options,
  rule = false,
  depth = 0,
}: {
  value: CardSelector;
  onChange: (value: CardSelector) => void;
  options: Map<string, ReferenceCategory>;
  rule?: boolean;
  depth?: number;
}) {
  const kind = value.Kind;
  const choices = [...options].filter(
    ([, c]) => !rule || c.Source === "Metadata",
  );
  const children =
    "Children" in value
      ? [...value.Children]
      : "Categories" in value && (kind === "AllOf" || kind === "AnyOf")
        ? value.Categories.map((c): CardSelector => ({
            Kind: "Category",
            Categories: [c],
          }))
        : [];
  const atomic =
    kind === "Category" && "Categories" in value
      ? value.Categories[0]
      : undefined;
  return (
    <div className="adv-selector">
      <select
        aria-label="Filter"
        value={kind}
        onChange={(e) => {
          const Kind = e.target.value as CardSelector["Kind"];
          if (Kind === "Any") onChange(any);
          else if (Kind === "Category") onChange(property);
          else if (Kind === "NumericRange") onChange(range);
          else if (Kind === "LevelAtLeast") onChange({ Kind, Minimum: 1 });
          else
            onChange({ Kind, Children: [kind === "Any" ? property : value] });
        }}
      >
        {!rule && !depth && <option value="Any">Any card</option>}
        <option value="Category">Category or property</option>
        <option value="NumericRange">Numeric range</option>
        <option value="LevelAtLeast">Verified minimum level</option>
        {(!rule || depth < 2) && <option value="AllOf">Same-card AND</option>}
        {(!rule || depth === 0) && <option value="AnyOf">OR</option>}
        {!rule && (
          <>
            <option value="Objective">Verified only</option>
            <option value="Not">NOT</option>
          </>
        )}
      </select>
      {atomic && (
        <select
          aria-label="Property"
          value={atomic}
          onChange={(e) =>
            onChange({ Kind: "Category", Categories: [e.target.value] })
          }
        >
          {!options.has(atomic) && <option value={atomic}>{atomic}</option>}
          {choices.map(([key, c]) => (
            <option key={key} value={key}>
              {c.Name}
            </option>
          ))}
        </select>
      )}
      {kind === "LevelAtLeast" && (
        <label>
          Level ≥
          <input
            type="number"
            required
            min={0}
            value={value.Minimum}
            onChange={(e) =>
              onChange({ ...value, Minimum: Number(e.target.value) })
            }
          />
        </label>
      )}
      {kind === "NumericRange" && (
        <>
          <select
            aria-label="Numeric property"
            value={value.Property}
            onChange={(e) =>
              onChange({
                ...value,
                Property: e.target.value as typeof value.Property,
              })
            }
          >
            {["Level", "Rank", "Link"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          {(["Minimum", "Maximum"] as const).map((bound) => (
            <label key={bound}>
              {bound}
              <input
                type="number"
                min={0}
                placeholder="Any"
                value={value[bound] ?? ""}
                onChange={(e) =>
                  onChange({
                    ...value,
                    [bound]:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              checked={value.ObjectiveOnly}
              onChange={(e) =>
                onChange({ ...value, ObjectiveOnly: e.target.checked })
              }
            />
            Verified only
          </label>
        </>
      )}
      {(kind === "AllOf" ||
        kind === "AnyOf" ||
        kind === "Objective" ||
        kind === "Not") && (
        <>
          {children.map((child, i) => (
            <div className="adv-clause" key={i}>
              <Selector
                value={child}
                depth={depth + 1}
                rule={rule}
                options={options}
                onChange={(next) => {
                  children[i] = next;
                  onChange({ Kind: kind, Children: children });
                }}
              />
              {children.length > 1 && (
                <button
                  onClick={() =>
                    onChange({
                      Kind: kind,
                      Children: children.filter((_, j) => i !== j),
                    })
                  }
                >
                  Remove filter
                </button>
              )}
            </div>
          ))}
          {(kind === "AllOf" || kind === "AnyOf") && (
            <button
              onClick={() =>
                onChange({ Kind: kind, Children: [...children, property] })
              }
            >
              Add {kind === "AllOf" ? "AND" : "OR"} filter
            </button>
          )}
        </>
      )}
    </div>
  );
}
