import { useState } from "react";
import {
  identity,
  Move,
  property,
  Selector,
  useDraft,
  type EditorProps,
} from "./advanced";
import type {
  CardSelector,
  ReferenceAlternative,
  ReferenceCardRequirement,
  ReferenceCategory,
  ReferenceCategoryRequirement,
  ReferenceCombo,
} from "./workspace";

type Leaf = ReferenceAlternative;
type Category = ReferenceCategory;
const base = (c: Category) => ({
  Name: c.Name,
  Source: c.Source,
  MetadataKey: c.MetadataKey,
});
const numeric = (
  name: string = "level",
  min = "1",
  max = "*",
  scope = "any",
): Category => ({
  Name: name[0].toUpperCase() + name.slice(1) + " " + min + "–" + max,
  Source: "Metadata",
  MetadataKey: ["numeric", name, min, max, scope].join(":"),
});
const definition = (c: Category): CardSelector => {
  if (c.MetadataKey?.startsWith("numeric:")) {
    const [, name, min, max, scope] = c.MetadataKey.split(":");
    const Property =
      name === "rank" ? "Rank" : name === "link" ? "Link" : "Level";
    if (Property === "Level" && scope === "objective" && max === "*")
      return { Kind: "LevelAtLeast", Minimum: Number(min) };
    return {
      Kind: "NumericRange",
      Property,
      Minimum: min === "*" ? null : Number(min),
      Maximum: max === "*" ? null : Number(max),
      ObjectiveOnly: scope === "objective",
    };
  }
  return { Kind: "Category", Categories: [identity(c)] };
};

export function Rules(props: EditorProps) {
  const { model, options, actions, panel, disabled, update } = useDraft(
    props,
    "rules",
  );
  const { entries, entryOrder, reference, comboIds } = model;
  const { Categories, ComboGroups, Combos } = reference;
  const [conflict, setConflict] = useState<{
    previous: string;
    proposed: string;
  }>();
  const [selected, select] = useState("");
  const entryId = entryOrder.includes(selected) ? selected : entryOrder[0];
  const entry = entries[entryId];
  const position = entryOrder.indexOf(entryId);
  const copies = model.copies.filter(
    (c) => c.entryId === entryId && c.section === "main",
  );
  const available = entryOrder.filter((id) =>
    model.copies.some((c) => c.section === "main" && c.entryId === id),
  );
  const [metadata, setMetadata] = useState("");
  const [propertyKey, setPropertyKey] = useState("");
  const setCopies = (id: string, n: number) => {
    if (!Number.isSafeInteger(n) || n < 0 || n > 262144) return;
    const current = model.copies.filter(
      (c) => c.entryId === id && c.section === "main",
    );
    const remove = new Set(current.slice(n).map((c) => c.id));
    model.copies = model.copies.filter((c) => !remove.has(c.id));
    for (let i = current.length; i < n; i++)
      model.copies.push({
        id: "copy-" + crypto.randomUUID(),
        passcode: null,
        entryId: id,
        section: "main",
        inferredSection: "main",
      });
    update();
  };
  const addProperty = (c: Category) => {
    if (entry.card.Categories.some((x) => identity(x) === identity(c))) return;
    entry.card.Categories.push(base(c));
    if (c.MetadataKey)
      (entry.card.ManualMetadataCategoryKeys ??= []).push(c.MetadataKey);
    setMetadata("");
    setPropertyKey("");
    update();
  };
  const defaultLeaf = (): Leaf => ({
    Kind: "Card",
    Card: {
      CardId: available[0],
      MinCount: 1,
      MaxCount: props.workspace.settings.handSize,
      MaximumMode: "HandSize",
    },
  });
  return (
    <section className="adv">
      <p>
        Each positive requirement needs a distinct physical copy. Use same-card
        AND for properties on one copy. OR alternatives share a single
        requirement.
      </p>
      <fieldset ref={panel} disabled={disabled}>
        <div className="adv-group">
          <div className="adv-row">
            <h3>Entries and assignments</h3>
            <button
              onClick={() => {
                const id = "entry-" + crypto.randomUUID();
                entries[id] = {
                  canonicalId: null,
                  passcode: null,
                  naturalSection: "main",
                  referenceKey: null,
                  catalogued: false,
                  card: {
                    Id: id,
                    Active: true,
                    Name: "Manual " + (entryOrder.length + 1),
                    Categories: [],
                  },
                };
                entryOrder.push(id);
                select(id);
                setCopies(id, 1);
              }}
            >
              Add manual entry
            </button>
          </div>
          {entry && (
            <>
              <div className="adv-row">
                <label>
                  Entry
                  <select
                    value={entryId}
                    onChange={(e) => select(e.target.value)}
                  >
                    {entryOrder.map((id, i) => (
                      <option key={id} value={id}>
                        {i + 1} · {entries[id].card.Name || id}
                      </option>
                    ))}
                  </select>
                </label>
                <Move
                  label="entry"
                  index={position}
                  length={entryOrder.length}
                  onMove={(j) => {
                    entryOrder.splice(j, 0, ...entryOrder.splice(position, 1));
                    select(entryId);
                    update();
                  }}
                />
                <label>
                  Entry name
                  <input
                    value={entry.card.Name ?? ""}
                    onChange={(e) => {
                      entry.card.Name = e.target.value;
                      update();
                    }}
                  />
                </label>
                {entry.passcode === null ? (
                  <label>
                    Main copies
                    <input
                      type="number"
                      min={0}
                      max={262144}
                      required
                      value={copies.length}
                      onChange={(e) =>
                        setCopies(entryId, Number(e.target.value))
                      }
                    />
                  </label>
                ) : (
                  <small>{copies.length} in Main</small>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={entry.card.Active}
                    onChange={(e) => {
                      entry.card.Active = e.target.checked;
                      update();
                    }}
                  />
                  Active entry
                </label>
              </div>
              {!copies.length && (
                <small>
                  Missing from Main. Requirements still reference this entry.
                </small>
              )}
              <div className="adv-row">
                {entry.card.Categories.map((c, i) => (
                  <button
                    key={identity(c)}
                    title={"Remove " + c.Name}
                    onClick={() => {
                      entry.card.Categories.splice(i, 1);
                      if (c.MetadataKey)
                        entry.card.ManualMetadataCategoryKeys =
                          entry.card.ManualMetadataCategoryKeys?.filter(
                            (k) => k !== c.MetadataKey,
                          );
                      update();
                    }}
                  >
                    {c.Name}
                    {c.MetadataKey &&
                    entry.card.ManualMetadataCategoryKeys?.includes(
                      c.MetadataKey,
                    )
                      ? " · manual"
                      : ""}{" "}
                    ×
                  </button>
                ))}
              </div>
              <div className="adv-row">
                <label>
                  Assign category or property
                  <select
                    value=""
                    onChange={(e) => addProperty(options.get(e.target.value)!)}
                  >
                    <option value="" disabled>
                      Choose a property…
                    </option>
                    {[...options]
                      .filter(
                        ([id]) =>
                          !entry.card.Categories.some(
                            (c) => identity(c) === id,
                          ),
                      )
                      .map(([id, c]) => (
                        <option key={id} value={id}>
                          {c.Name}
                        </option>
                      ))}
                  </select>
                </label>
                {props.calculation.builtIns.some((c) => c.Id === entryId) && (
                  <button
                    onClick={() => {
                      const original = props.calculation.builtIns.find(
                        (c) => c.Id === entryId,
                      )!;
                      entry.card.Categories = [
                        ...entry.card.Categories.filter(
                          (c) => c.Source !== "Metadata",
                        ),
                        ...original.Categories.filter(
                          (c) => c.Source === "Metadata",
                        ).map(base),
                      ] as typeof entry.card.Categories;
                      entry.card.ManualMetadataCategoryKeys = [];
                      update();
                    }}
                  >
                    Restore metadata
                  </button>
                )}
              </div>
              <details>
                <summary>Custom metadata override</summary>
                <div className="adv-row">
                  <label>
                    Property label
                    <input
                      value={metadata}
                      placeholder="Level 4"
                      onChange={(e) => setMetadata(e.target.value)}
                    />
                  </label>
                  <label>
                    Metadata key
                    <input
                      value={propertyKey}
                      placeholder="level:4"
                      onChange={(e) => setPropertyKey(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={
                      !metadata.trim() ||
                      !propertyKey.trim() ||
                      propertyKey.startsWith("numeric:")
                    }
                    onClick={() =>
                      addProperty({
                        Name: metadata.trim(),
                        MetadataKey: propertyKey.trim(),
                        Source: "Metadata",
                      })
                    }
                  >
                    Assign override
                  </button>
                </div>
                <small>
                  Overrides are excluded from verified-only filters. Level, rank
                  and link require a Monster property.
                </small>
              </details>
            </>
          )}
        </div>
        <div className="adv-group">
          <div className="adv-row">
            <h3>Categories</h3>
            <button
              onClick={() => {
                let i = Categories.length + 1;
                while (options.has("user:Category " + i)) i++;
                Categories.push({ Name: "Category " + i, Source: "User" });
                update();
              }}
            >
              Add category
            </button>
          </div>
          {Categories.map((c, i) => {
            if (c.Source === "Metadata") return null;
            const usedBy = (value: unknown): boolean =>
              !!value &&
              typeof value === "object" &&
              (("Name" in value &&
                value.Name === c.Name &&
                !("Source" in value && value.Source === "Metadata") &&
                !("Categories" in value) &&
                !("Id" in value)) ||
                ("Categories" in value &&
                  Array.isArray(value.Categories) &&
                  value.Categories.includes(identity(c))) ||
                Object.values(value).some(usedBy));
            const inUse = usedBy(Combos) || usedBy(entries);
            return (
              <div key={i}>
                <div className="adv-row">
                  <label>
                    Category name
                    <input
                      required
                      value={
                        conflict?.previous === c.Name
                          ? conflict.proposed
                          : c.Name
                      }
                      onBlur={() => setConflict(undefined)}
                      onChange={(e) => {
                        const old = identity(c),
                          name = e.target.value;
                        // A partially typed name can equal another category. Keep the
                        // existing identity until the new name is unambiguous.
                        if (name !== c.Name && options.has("user:" + name)) {
                          setConflict({ previous: c.Name, proposed: name });
                          return;
                        }
                        setConflict(undefined);
                        const rename = (obj: unknown) => {
                          if (!obj || typeof obj !== "object") return;
                          if (
                            "Name" in obj &&
                            obj.Name === c.Name &&
                            !("Id" in obj) &&
                            !("Categories" in obj) &&
                            !("Source" in obj && obj.Source === "Metadata")
                          )
                            obj.Name = name;
                          if (
                            "Categories" in obj &&
                            Array.isArray(obj.Categories)
                          )
                            obj.Categories = obj.Categories.map((x) =>
                              x === old ? "user:" + name : x,
                            );
                          Object.values(obj).forEach(rename);
                        };
                        rename(entries);
                        rename(Combos);
                        if (
                          reference.CategoryColorIndices &&
                          Object.hasOwn(reference.CategoryColorIndices, old)
                        ) {
                          reference.CategoryColorIndices["user:" + name] =
                            reference.CategoryColorIndices[old];
                          delete reference.CategoryColorIndices[old];
                        }
                        c.Name = name;
                        update();
                      }}
                    />
                  </label>
                  {conflict?.previous === c.Name && (
                    <small role="alert">
                      This name is in use. Choose a distinct name to rename the
                      category.
                    </small>
                  )}
                  <Move
                    label="category"
                    index={i}
                    length={Categories.length}
                    onMove={(j) => {
                      Categories.splice(j, 0, ...Categories.splice(i, 1));
                      update();
                    }}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={!!c.Rule}
                      onChange={(e) => {
                        c.Rule = e.target.checked
                          ? (structuredClone(property) as typeof c.Rule)
                          : undefined;
                        update();
                      }}
                    />
                    Rule-based membership
                  </label>
                  <button
                    disabled={inUse}
                    title={
                      inUse
                        ? "Remove assignments and requirements first"
                        : undefined
                    }
                    onClick={() => {
                      Categories.splice(i, 1);
                      update();
                    }}
                  >
                    Delete category
                  </button>
                </div>
                {c.Rule && (
                  <Selector
                    value={c.Rule}
                    options={options}
                    rule
                    onChange={(s) => {
                      c.Rule = s as typeof c.Rule;
                      update();
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
        <div className="adv-group">
          <div className="adv-row">
            <h3>Groups</h3>
            <button
              onClick={() => {
                ComboGroups.push({
                  Id: "group-" + crypto.randomUUID(),
                  Name: "Group " + (ComboGroups.length + 1),
                });
                update();
              }}
            >
              Add group
            </button>
          </div>
          {ComboGroups.map((g, i) => (
            <div className="adv-row" key={g.Id}>
              <label>
                Group name
                <input
                  required
                  value={g.Name}
                  onChange={(e) => {
                    g.Name = e.target.value;
                    update();
                  }}
                />
              </label>
              <Move
                label="group"
                index={i}
                length={ComboGroups.length}
                onMove={(j) => {
                  ComboGroups.splice(j, 0, ...ComboGroups.splice(i, 1));
                  update();
                }}
              />
              <button
                onClick={() => {
                  ComboGroups.splice(i, 1);
                  for (const r of Combos)
                    if (r.GroupId === g.Id) r.GroupId = null;
                  update();
                }}
              >
                Delete group
              </button>
            </div>
          ))}
        </div>
        <div className="adv-row">
          <h3>Combos</h3>
          <button
            disabled={!available.length}
            onClick={() => {
              comboIds.push("combo-" + crypto.randomUUID());
              Combos.push({
                Name: "Combo " + (Combos.length + 1),
                Active: true,
                Categories: [],
                Cards: [
                  {
                    CardId: available[0],
                    MinCount: 1,
                    MaxCount: props.workspace.settings.handSize,
                    MaximumMode: "HandSize",
                  },
                ],
              });
              update();
            }}
          >
            Add combo
          </button>
          {!available.length && <small>Add a Main Deck entry first.</small>}
        </div>
        {Combos.map((combo, i) => {
          const categories = combo.Categories.map((Category): Leaf[] => [
            { Kind: "Category", Category },
          ]);
          const cards = (combo.Cards ?? []).map((Card): Leaf[] => [
            { Kind: "Card", Card },
          ]);
          const groups = (combo.AlternativeGroups ?? []).map(
            (g) => [...g.Alternatives] as Leaf[],
          );
          const rows = combo.RequirementOrder?.map(
            ({ Kind, Index }) =>
              ({ Category: categories, Card: cards, Group: groups })[Kind][
                Index
              ],
          ) ?? [...categories, ...cards, ...groups];
          const commitRows = () => {
            const Cards: ReferenceCardRequirement[] = [],
              Categories: ReferenceCategoryRequirement[] = [],
              AlternativeGroups: { Alternatives: Leaf[] }[] = [];
            const RequirementOrder = rows.map(
              (
                leaves,
              ): NonNullable<ReferenceCombo["RequirementOrder"]>[number] => {
                const leaf = leaves[0];
                if (leaves.length > 1)
                  return {
                    Kind: "Group",
                    Index: AlternativeGroups.push({ Alternatives: leaves }) - 1,
                  };
                return leaf.Kind === "Card"
                  ? { Kind: "Card", Index: Cards.push(leaf.Card) - 1 }
                  : {
                      Kind: "Category",
                      Index: Categories.push(leaf.Category) - 1,
                    };
              },
            );
            Object.assign(combo, {
              Cards,
              Categories,
              AlternativeGroups,
              RequirementOrder,
            });
            update();
          };
          return (
            <div className="adv-group" key={comboIds[i]}>
              <div className="adv-row">
                <label>
                  Combo name
                  <input
                    value={combo.Name ?? ""}
                    onChange={(e) => {
                      combo.Name = e.target.value;
                      update();
                    }}
                  />
                </label>
                <label>
                  Group
                  <select
                    value={combo.GroupId ?? ""}
                    onChange={(e) => {
                      combo.GroupId = e.target.value || null;
                      update();
                    }}
                  >
                    <option value="">Ungrouped</option>
                    {ComboGroups.map((g) => (
                      <option key={g.Id} value={g.Id}>
                        {g.Name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={combo.Active !== false}
                    onChange={(e) => {
                      combo.Active = e.target.checked;
                      update();
                    }}
                  />
                  Active combo
                </label>
                <Move
                  label="combo"
                  index={i}
                  length={Combos.length}
                  onMove={(j) => {
                    Combos.splice(j, 0, ...Combos.splice(i, 1));
                    comboIds.splice(j, 0, ...comboIds.splice(i, 1));
                    update();
                  }}
                />
                <button
                  onClick={() => {
                    Combos.splice(i, 1);
                    comboIds.splice(i, 1);
                    update();
                  }}
                >
                  Delete combo
                </button>
              </div>
              {rows.map((leaves, j) => (
                <div className="adv-clause" key={j}>
                  <div className="adv-row">
                    <strong>
                      {j ? "AND · " : ""}Requirement {j + 1}
                    </strong>
                    <Move
                      label="requirement"
                      index={j}
                      length={rows.length}
                      onMove={(k) => {
                        rows.splice(k, 0, ...rows.splice(j, 1));
                        commitRows();
                      }}
                    />
                    <button
                      disabled={rows.length === 1}
                      onClick={() => {
                        rows.splice(j, 1);
                        commitRows();
                      }}
                    >
                      Remove requirement
                    </button>
                  </div>
                  {leaves.map((leaf, k) => {
                    const requirement =
                      leaf.Kind === "Card" ? leaf.Card : leaf.Category;
                    const { MinCount, MaxCount, MaximumMode } = requirement;
                    const bounds = { MinCount, MaxCount, MaximumMode };
                    const items =
                      leaf.Kind === "Card"
                        ? []
                        : "BaseCategory" in leaf.Category
                          ? [leaf.Category.BaseCategory]
                          : [...leaf.Category.CategoryBases];
                    const setItems = (items: Category[]) => {
                      const Category: ReferenceCategoryRequirement =
                        items.length === 1
                          ? { ...bounds, BaseCategory: base(items[0]) }
                          : {
                              ...bounds,
                              CategoryBases: items.map(base),
                              Selector: {
                                Kind: "AllOf",
                                Children: items.map(definition),
                              },
                            };
                      leaves[k] = { Kind: "Category", Category };
                      commitRows();
                    };
                    const id =
                      leaf.Kind === "Card"
                        ? "card:" + leaf.Card.CardId
                        : identity(items[0]);
                    const choices = new Map(options);
                    for (const item of items) choices.set(identity(item), item);
                    return (
                      <div key={k} className="adv-row">
                        {k > 0 && <strong>OR</strong>}
                        {(items.length ? items : [null]).map((item, index) => (
                          <label key={index}>
                            {index ? "AND" : "Target"}
                            <select
                              value={item ? identity(item) : id}
                              onChange={(e) => {
                                const value = e.target.value;
                                if (value.startsWith("card:")) {
                                  leaves[k] = {
                                    Kind: "Card",
                                    Card: { ...bounds, CardId: value.slice(5) },
                                  };
                                  commitRows();
                                } else {
                                  items[index] =
                                    value === "numeric"
                                      ? numeric()
                                      : choices.get(value)!;
                                  setItems(items);
                                }
                              }}
                            >
                              {!index &&
                                entryOrder.map((id, n) => (
                                  <option key={id} value={"card:" + id}>
                                    {n + 1} · {entries[id].card.Name || id}
                                    {available.includes(id) &&
                                    entries[id].card.Active
                                      ? ""
                                      : " (missing)"}
                                  </option>
                                ))}
                              <option value="numeric">Numeric range…</option>
                              {[...choices].map(([key, c]) => (
                                <option key={key} value={key}>
                                  {c.Name}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                        {items.map((item, index) => {
                          if (!item.MetadataKey?.startsWith("numeric:"))
                            return null;
                          const [, name, min, max, scope] =
                            item.MetadataKey.split(":");
                          const change = (next: Category) => {
                            items[index] = next;
                            setItems(items);
                          };
                          return (
                            <div className="adv-row" key={index}>
                              <label>
                                Range property
                                <select
                                  value={name}
                                  onChange={(e) =>
                                    change(
                                      numeric(e.target.value, min, max, scope),
                                    )
                                  }
                                >
                                  <option value="level">Level</option>
                                  <option value="rank">Rank</option>
                                  <option value="link">Link</option>
                                </select>
                              </label>
                              <label>
                                Range minimum
                                <input
                                  type="number"
                                  min={0}
                                  required={max === "*"}
                                  value={min === "*" ? "" : min}
                                  placeholder="Any"
                                  onChange={(e) =>
                                    change(
                                      numeric(
                                        name,
                                        e.target.value || "*",
                                        max,
                                        scope,
                                      ),
                                    )
                                  }
                                />
                              </label>
                              <label>
                                Range maximum
                                <input
                                  type="number"
                                  min={min === "*" ? 0 : Number(min)}
                                  placeholder="Any"
                                  value={max === "*" ? "" : max}
                                  onChange={(e) =>
                                    change(
                                      numeric(
                                        name,
                                        min,
                                        e.target.value || "*",
                                        scope,
                                      ),
                                    )
                                  }
                                />
                              </label>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={scope === "objective"}
                                  onChange={(e) =>
                                    change(
                                      numeric(
                                        name,
                                        min,
                                        max,
                                        e.target.checked ? "objective" : "any",
                                      ),
                                    )
                                  }
                                />
                                Verified only
                              </label>
                            </div>
                          );
                        })}
                        {items.length > 0 && (
                          <>
                            <button
                              onClick={() =>
                                setItems([
                                  ...items,
                                  [...options.values()].find(
                                    (c) =>
                                      !items.some(
                                        (x) => identity(x) === identity(c),
                                      ),
                                  ) ?? numeric(),
                                ])
                              }
                            >
                              Same-card AND
                            </button>
                            {items.length > 1 && (
                              <button
                                onClick={() => setItems(items.slice(0, -1))}
                              >
                                Remove AND
                              </button>
                            )}
                          </>
                        )}
                        <label>
                          Minimum
                          <input
                            type="number"
                            min={0}
                            required
                            value={MinCount}
                            onChange={(e) => {
                              Object.assign(requirement, {
                                MinCount: Number(e.target.value),
                              });
                              commitRows();
                            }}
                          />
                        </label>
                        <label>
                          Maximum
                          <input
                            type="number"
                            min={MinCount}
                            disabled={MaximumMode === "HandSize"}
                            placeholder="Any"
                            value={MaximumMode === "HandSize" ? "" : MaxCount}
                            required
                            onChange={(e) => {
                              Object.assign(requirement, {
                                MaxCount: Number(e.target.value),
                              });
                              commitRows();
                            }}
                          />
                        </label>
                        <label>
                          <input
                            type="checkbox"
                            checked={MaximumMode === "HandSize"}
                            onChange={(e) => {
                              Object.assign(requirement, {
                                MaximumMode: e.target.checked
                                  ? "HandSize"
                                  : "Fixed",
                              });
                              commitRows();
                            }}
                          />
                          Any
                        </label>
                        <button
                          onClick={() => {
                            Object.assign(requirement, {
                              MinCount: 0,
                              MaxCount: 0,
                              MaximumMode: "Fixed",
                            });
                            commitRows();
                          }}
                        >
                          Exclude
                        </button>
                        {leaves.length > 1 && (
                          <>
                            <Move
                              label="alternative"
                              index={k}
                              length={leaves.length}
                              onMove={(n) => {
                                leaves.splice(n, 0, ...leaves.splice(k, 1));
                                commitRows();
                              }}
                            />
                            <button
                              onClick={() => {
                                leaves.splice(k, 1);
                                commitRows();
                              }}
                            >
                              Remove alternative
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                  <button
                    disabled={!available.length}
                    onClick={() => {
                      leaves.push(defaultLeaf());
                      commitRows();
                    }}
                  >
                    Add OR alternative
                  </button>
                </div>
              ))}
              <button
                disabled={!available.length}
                onClick={() => {
                  rows.push([defaultLeaf()]);
                  commitRows();
                }}
              >
                Add requirement
              </button>
            </div>
          );
        })}
      </fieldset>
      {actions}
    </section>
  );
}
