import type { ExplateSyntaxNode } from "@dev.hiconic/explate_explate-api-model";

/** A small grammar topology. Punctuation is always a terminal, never metasyntax. */
export type SyntaxNode =
  | { kind: "terminal" | "slot"; label: string; target?: string }
  | { kind: "empty" }
  | { kind: "sequence" | "choice"; children: SyntaxNode[] }
  | { kind: "optional" | "repeat"; child: SyntaxNode };

const terminal = (label: string): SyntaxNode => ({ kind: "terminal", label });
const slot = (label: string, target?: string): SyntaxNode => ({ kind: "slot", label, target });
const sequence = (...children: SyntaxNode[]): SyntaxNode => ({ kind: "sequence", children });
const choice = (...children: SyntaxNode[]): SyntaxNode => ({ kind: "choice", children });
const empty = (): SyntaxNode => ({ kind: "empty" });

export type TemplateForm = "output" | "silent" | "instruction" | "comment";
/** Fixed template boundaries are data, separate from ordinary function syntax. */
const templateFormGraphs: Record<TemplateForm, SyntaxNode> = {
  output: sequence(terminal("${"), slot("expression", "functions"), terminal("}")),
  silent: sequence(terminal("%{"), slot("statements", "functions"), terminal("}")),
  instruction: sequence(terminal("%("), slot("instruction", "instructions"), terminal(")")),
  comment: sequence(terminal("#{"), slot("comment"), terminal("}")),
};
export const templateFormGraph = (form: TemplateForm): SyntaxNode => templateFormGraphs[form];

export type SyntaxShape = { kind: "terminal" | "slot"; label: string; target?: string; x: number; y: number; width: number; height: number };
export type SyntaxLayout = { width: number; height: number; center: number; paths: string[]; shapes: SyntaxShape[] };

function move(layout: SyntaxLayout, x: number, y: number): SyntaxLayout {
  return {
    ...layout,
    paths: layout.paths.map(path => path.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g,
      (_, px: string, py: string) => `${Number(px) + x},${Number(py) + y}`)),
    shapes: layout.shapes.map(shape => ({ ...shape, x: shape.x + x, y: shape.y + y })),
  };
}

export function layoutSyntax(node: SyntaxNode): SyntaxLayout {
  if (node.kind === "terminal" || node.kind === "slot") {
    const width = Math.max(34, Math.ceil(node.label.length * 7.7) + 22);
    return { width, height: 34, center: 17, paths: [],
      shapes: [{ kind: node.kind, label: node.label, target: node.target, x: 0, y: 0, width, height: 34 }] };
  }
  if (node.kind === "empty") return { width: 30, height: 34, center: 17, paths: ["M0,17 L30,17"], shapes: [] };
  if (node.kind === "optional") return layoutSyntax(choice(empty(), node.child));
  if (node.kind === "repeat") {
    const child = layoutSyntax(node.child);
    const placed = move(child, 24, 0);
    const width = child.width + 48, bottom = child.height + 20;
    return { width, height: bottom + 12, center: child.center, shapes: placed.shapes,
      paths: [...placed.paths, `M0,${child.center} L24,${child.center}`,
        `M${width - 24},${child.center} L${width},${child.center}`,
        `M${width - 12},${child.center} L${width - 12},${bottom} L12,${bottom} L12,${child.center} L18,${child.center}`] };
  }
  const children = ("children" in node ? node.children : []).map(layoutSyntax);
  if (!children.length) return layoutSyntax(empty());
  if (node.kind === "sequence") {
    const gap = 18, height = Math.max(...children.map(child => child.height));
    const center = height / 2;
    let x = 0;
    const shapes: SyntaxShape[] = [], paths: string[] = [];
    children.forEach((child, index) => {
      const placed = move(child, x, center - child.center);
      shapes.push(...placed.shapes);
      paths.push(...placed.paths);
      x += child.width;
      if (index < children.length - 1) { paths.push(`M${x},${center} L${x + gap},${center}`); x += gap; }
    });
    return { width: x, height, center, shapes, paths };
  }
  const gap = 14, inset = 24, innerWidth = Math.max(...children.map(child => child.width));
  const width = innerWidth + inset * 2;
  const height = children.reduce((sum, child) => sum + child.height, 0) + gap * (children.length - 1);
  const center = height / 2;
  const shapes: SyntaxShape[] = [], paths: string[] = [];
  let y = 0;
  const branchCenters: number[] = [];
  for (const child of children) {
    const branchCenter = y + child.center;
    branchCenters.push(branchCenter);
    const placed = move(child, inset, y);
    shapes.push(...placed.shapes);
    paths.push(...placed.paths, `M18,${branchCenter} L${inset},${branchCenter}`,
      `M${inset + child.width},${branchCenter} L${width - 18},${branchCenter}`);
    y += child.height + gap;
  }
  paths.push(`M0,${center} L18,${center}`, `M18,${branchCenters[0]} L18,${branchCenters.at(-1)}`,
    `M${width - 18},${branchCenters[0]} L${width - 18},${branchCenters.at(-1)}`,
    `M${width - 18},${center} L${width},${center}`);
  return { width, height, center, shapes, paths };
}

/** Convert modeled topology; no function or instruction names are interpreted here. */
export function modelSyntax(node: ExplateSyntaxNode): SyntaxNode {
  const kind = node.kind;
  if (kind === "terminal" || kind === "slot") return { kind, label: node.label ?? "", target: node.target ?? undefined };
  if (kind === "empty") return { kind };
  const children = node.children == null ? [] : Array.from(node.children as Iterable<ExplateSyntaxNode>).map(modelSyntax);
  if (kind === "sequence" || kind === "choice") return { kind, children };
  if (kind === "optional" || kind === "repeat") return { kind, child: children[0] ?? empty() };
  throw new Error(`Unknown syntax graph node: ${kind}`);
}
