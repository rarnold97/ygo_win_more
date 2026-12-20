import type { Node, Edge } from "@xyflow/react";
import type { Combo, Card, Step } from "./generated/content";
export type StepNode = Node<
  { step: Step; cards: Card[]; nodeHeight: number; onCard?: (card: Card) => void },
  "step"
>;
export function wrappedActionLines(action: string, width = 38): string[] {
  const words = action.trim().split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && `${line} ${word}`.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}
function stepNodeHeight(step: Step): number {
  return Math.max(230, 166 + wrappedActionLines(step.action).length * 16);
}
export async function layoutCombo(
  combo: Combo,
): Promise<{ nodes: StepNode[]; edges: Edge[] }> {
  const { default: ELK } = await import("elkjs/lib/elk.bundled.js");
  const elk = new ELK();
  const graph = await elk.layout({
    id: combo.id,
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.spacing.nodeNode": "70",
      "elk.layered.spacing.nodeNodeBetweenLayers": "75",
    },
    children: combo.steps.map((step) => ({
      id: step.id,
      width: 290,
      height: stepNodeHeight(step),
    })),
    edges: (combo.branches ?? []).map((edge) => ({
      id: edge.id,
      sources: [edge.source],
      targets: [edge.target],
    })),
  });
  return {
    nodes: combo.steps.map((step) => {
      const n = graph.children!.find((n) => n.id === step.id)!;
      return {
        id: step.id,
        type: "step",
        position: { x: n.x ?? 0, y: n.y ?? 0 },
        width: 290,
        height: stepNodeHeight(step),
        data: { step, cards: [], nodeHeight: stepNodeHeight(step) },
      };
    }),
    edges: (combo.branches ?? []).map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.condition,
      type: "smoothstep",
      animated: false,
      data: { interruption: edge.category === "interruption" },
      style: {
        stroke: edge.category === "interruption" ? "var(--millennium-gold)" : "var(--silver-dust)",
        strokeWidth: 2,
      },
      labelStyle: { fill: "var(--ivory-parchment)", fontSize: 12 },
      labelBgStyle: { fill: "var(--dark-obsidian)" },
      labelBgPadding: [8, 5] as [number, number],
    })),
  };
}
export function downloadFile(name: string, body: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function comboSvg(combo: Combo, cards: Card[]): Promise<string> {
  const graph = await layoutCombo(combo);
  const width = Math.max(...graph.nodes.map((n) => n.position.x + 320)) + 30,
    height =
      Math.max(
        ...graph.nodes.map((n) => n.position.y + (n.height ?? n.data.nodeHeight) + 20),
      ) + 30;
  const xml = document.implementation.createDocument(
    "http://www.w3.org/2000/svg",
    "svg",
    null,
  );
  const svg = xml.documentElement;
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const element = (
    tag: string,
    attrs: Record<string, string>,
    text?: string,
  ) => {
    const e = xml.createElementNS(svg.namespaceURI, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text) e.textContent = text;
    svg.appendChild(e);
    return e;
  };
  element("rect", {
    width: String(width),
    height: String(height),
    fill: "#0D0E14",
  });
  for (const edge of graph.edges) {
    const a = graph.nodes.find((n) => n.id === edge.source)!,
      b = graph.nodes.find((n) => n.id === edge.target)!;
    element("path", {
      d: `M ${a.position.x + 145} ${a.position.y + (a.height ?? a.data.nodeHeight)} L ${b.position.x + 145} ${b.position.y}`,
      stroke: edge.data?.interruption === true ? "#D4AF37" : "#9CA3AF",
      "stroke-width": "2",
      fill: "none",
    });
    const label = element(
      "text",
      {
        x: String(b.position.x + 150),
        y: String(b.position.y - 14),
        fill: "#F4F1EA",
        "font-size": "11",
      },
      String(edge.label),
    );
    label.setAttribute("text-anchor", "middle");
  }
  for (const node of graph.nodes) {
    const { x, y } = node.position;
    const step = node.data.step;
    element("rect", {
      "data-step-id": step.id,
      "data-action": step.action,
      x: String(x),
      y: String(y),
      width: "290",
      height: String(node.height ?? node.data.nodeHeight),
      rx: "12",
      fill: "#181A26",
      stroke: "#6A4C93",
    });
    element(
      "text",
      {
        x: String(x + 14),
        y: String(y + 21),
        fill: "#D4AF37",
        "font-size": "12",
      },
      `${step.id} · ${step.phase ?? "Step"}`,
    );
    const label = wrappedActionLines(step.action);
    label.forEach((line, i) =>
      element(
        "text",
        {
          x: String(x + 14),
          y: String(y + 43 + i * 16),
          fill: "#F4F1EA",
          "font-size": "12",
        },
        line.trim(),
      ),
    );
    for (const [index, id] of (step.cards ?? []).slice(0, 2).entries()) {
      const card = cards.find((c) => c.id === id);
      if (!card) continue;
      let embedded: string | null = null;
      if (card.art) {
        try {
          const response = await fetch(card.art);
          if (
            response.ok &&
            response.headers.get("content-type")?.startsWith("image/")
          ) {
            const blob = await response.blob();
            embedded = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });
          }
        } catch {
          /* Named fallback is part of the export contract. */
        }
      }
      if (embedded)
        element("image", {
          x: String(x + 14 + index * 130),
          y: String(y + 54 + label.length * 16),
          width: "70",
          height: "100",
          href: embedded,
        });
      else
        element(
          "text",
          {
            x: String(x + 14),
            y: String(y + 145 + index * 23),
            fill: "#F4F1EA",
            "font-size": "11",
          },
          card.name.slice(0, 43),
        );
    }
  }
  return new XMLSerializer().serializeToString(svg);
}
export async function exportComboSvg(
  combo: Combo,
  cards: Card[],
): Promise<void> {
  downloadFile(`${combo.id}.svg`, await comboSvg(combo, cards), "image/svg+xml");
}
