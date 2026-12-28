import { useState } from "react";
import type { CatalogCard } from "./catalog";
import {
  deckSections,
  type Edit,
  type Workspace,
  type WorkspaceCopy,
} from "./workspace";

export function Face({ card, name }: { card?: CatalogCard; name: string }) {
  const [failed, setFailed] = useState<string>();
  return card?.faceUrl && failed !== card.faceUrl ? (
    <img
      className="calc-face"
      src={card.faceUrl}
      alt={name}
      draggable={false}
      onError={() => setFailed(card.faceUrl!)}
    />
  ) : (
    <span className="calc-missing">{name}</span>
  );
}

export function DeckGrid({
  labels,
  onTag,
  brush,
  workspace,
  catalog,
  selected,
  select,
  dispatch,
  preview,
  zoom,
  toggleZoom,
}: {
  brush?: string;
  labels: ReturnType<typeof import("./workspace").labelsFor>;
  onTag?: (id: string) => void;
  workspace: Workspace;
  catalog: ReadonlyMap<number, CatalogCard>;
  selected?: WorkspaceCopy;
  select: (id: string) => void;
  dispatch: (action: Edit) => void;
  zoom: boolean;
  toggleZoom: (card?: CatalogCard) => void;
  preview: (card: CatalogCard) => void;
}) {
  const entry = selected && workspace.entries[selected.entryId];
  const current =
    selected?.passcode != null ? catalog.get(selected.passcode) : undefined;
  const target =
    selected?.section === "side"
      ? (entry?.naturalSection ?? selected.inferredSection)
      : "side";
  const add = (copy: WorkspaceCopy) => {
    if (copy.passcode !== null)
      dispatch({
        type: "add",
        passcode: copy.passcode,
        card: catalog.get(copy.passcode),
        entryId: copy.entryId,
        section: copy.section,
      });
  };
  return (
    <>
      <div
        className="calc-zoom-controls"
        style={onTag ? { display: "none" } : undefined}
      >
        <button
          aria-label="Card zoom"
          aria-pressed={zoom}
          onClick={() => toggleZoom()}
        >
          Card zoom · {zoom ? "On" : "Off"}
        </button>
        <span>Middle-click a card to toggle zoom</span>
      </div>
      {onTag ? null : selected && entry ? (
        <div className="calc-selection">
          <strong>{entry.card.Name ?? entry.card.Id}</strong>
          <div className="calc-actions">
            <button
              aria-label="Remove copy"
              onClick={() => dispatch({ type: "remove", copyId: selected.id })}
            >
              −
            </button>
            <button
              aria-label="Add copy"
              disabled={selected.passcode === null}
              onClick={() => add(selected)}
            >
              +
            </button>
            {target && (
              <button
                onClick={() =>
                  dispatch({
                    type: "move",
                    copyId: selected.id,
                    section: target,
                  })
                }
              >
                Move to {target[0].toUpperCase() + target.slice(1)}
              </button>
            )}
            {current && (
              <button onClick={() => preview(current)}>Preview</button>
            )}
            {selected.passcode !== null && (
              <button
                onClick={() => {
                  const value = window.prompt(
                    "Correct this copy’s passcode",
                    String(selected.passcode),
                  );
                  if (value !== null) {
                    const passcode = /^\d+$/.test(value.trim())
                      ? Number(value)
                      : NaN;
                    dispatch({
                      type: "correct",
                      copyId: selected.id,
                      passcode,
                      card: catalog.get(passcode),
                    });
                  }
                }}
              >
                Correct ID
              </button>
            )}
            {workspace.copies.filter((c) => c.entryId === selected.entryId)
              .length > 1 && (
              <button
                onClick={() =>
                  dispatch({ type: "split", copyIds: [selected.id] })
                }
              >
                Split entry
              </button>
            )}
            <button
              onClick={() =>
                dispatch({
                  type: "activate",
                  entryId: selected.entryId,
                  active: !entry.card.Active,
                })
              }
            >
              {entry.card.Active ? "Disable" : "Enable"} entry
            </button>
          </div>
        </div>
      ) : (
        <p className="calc-hint">
          Select a card to edit copies or see its odds. Drag between sections or
          right-click to remove.
        </p>
      )}
      {deckSections.map((section) => {
        const cards = workspace.copies.filter((c) => c.section === section);
        const title = section[0].toUpperCase() + section.slice(1) + " Deck";
        return (
          <section
            className="calc-section"
            data-section={section}
            aria-label={title}
            key={section}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const copyId = event.dataTransfer.getData(
                "application/x-calculator-copy",
              );
              const target = (event.target as Element).closest(
                "[data-position]",
              );
              if (copyId)
                dispatch({
                  type: "move",
                  copyId,
                  section,
                  index: target
                    ? Number(target.getAttribute("data-position"))
                    : undefined,
                });
            }}
          >
            <h3>
              {title} <span>{cards.length}</span>
            </h3>
            <div className="calc-tiles">
              {cards.map((copy, index) => {
                const { card } = workspace.entries[copy.entryId];
                const name = card.Name || card.Id;
                const info =
                  copy.passcode === null
                    ? undefined
                    : catalog.get(copy.passcode);
                const colors = labels
                  .filter((l) => l.ids.has(copy.entryId))
                  .map((l) => l.color);
                return (
                  <button
                    key={copy.id}
                    className="calc-tile"
                    style={{
                      position: "relative",
                      cursor: onTag ? "pointer" : undefined,
                    }}
                    title={name}
                    aria-label={name + " · " + title + " " + (index + 1)}
                    aria-pressed={
                      onTag
                        ? labels.some(
                            (l) => l.name === brush && l.ids.has(copy.entryId),
                          )
                        : selected?.id === copy.id
                    }
                    data-passcode={copy.passcode ?? ""}
                    data-position={index}
                    data-active={card.Active}
                    draggable={!onTag}
                    onDragStart={(event) =>
                      event.dataTransfer.setData(
                        "application/x-calculator-copy",
                        copy.id,
                      )
                    }
                    onClick={(event) => {
                      if (onTag) return onTag(copy.entryId);
                      select(copy.id);
                      if (zoom && info && event.detail > 0) preview(info);
                    }}
                    onMouseDown={(event) => {
                      if (event.button !== 1) return;
                      event.preventDefault();
                      if (onTag) return;
                      select(copy.id);
                      toggleZoom(info);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      if (onTag) return;
                      dispatch({ type: "remove", copyId: copy.id });
                    }}
                    onKeyDown={(event) => {
                      if (onTag) return;
                      if (
                        ["Delete", "Backspace", "-", "+"].includes(event.key)
                      ) {
                        event.preventDefault();
                        if (event.key === "+") add(copy);
                        else dispatch({ type: "remove", copyId: copy.id });
                      } else if (
                        event.altKey &&
                        ["ArrowLeft", "ArrowRight"].includes(event.key)
                      ) {
                        event.preventDefault();
                        dispatch({
                          type: "reorder",
                          copyId: copy.id,
                          index: Math.max(
                            0,
                            Math.min(
                              cards.length - 1,
                              index + (event.key === "ArrowLeft" ? -1 : 1),
                            ),
                          ),
                        });
                      }
                    }}
                  >
                    <Face card={info} name={name} />
                    {!!colors.length && (
                      <span
                        className="tagframe"
                        style={{
                          background:
                            "conic-gradient(" +
                            colors
                              .map(
                                (color, i) =>
                                  color +
                                  " " +
                                  (100 * i) / colors.length +
                                  "% " +
                                  (100 * (i + 1)) / colors.length +
                                  "%",
                              )
                              .join(",") +
                            ")",
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
            {!cards.length && (
              <div className="calc-empty">No cards in {title}</div>
            )}
          </section>
        );
      })}
    </>
  );
}
