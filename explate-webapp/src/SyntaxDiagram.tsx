import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { ChevronRight } from "lucide-solid";
import type { ExplateFunction } from "@dev.hiconic/explate_explate-api-model";
import { layoutSyntax, modelSyntax, type SyntaxNode } from "./syntaxGraph";

export function SyntaxRailroad(props: {
  node: SyntaxNode;
  label: string;
  subtitle?: string;
  legend?: string;
  id?: string;
  onTarget?: (target: string, origin: { x: number; y: number }) => void;
}) {
  const layout = createMemo(() => layoutSyntax(props.node));
  const follow = (target: string, element: SVGGElement) => {
    const graph = element.ownerSVGElement?.getBoundingClientRect();
    const node = element.getBoundingClientRect();
    const origin = graph ? {
      x: Math.max(5, Math.min(95, ((node.left + node.width / 2 - graph.left) / graph.width) * 100)),
      y: Math.max(5, Math.min(95, ((node.top + node.height / 2 - graph.top) / graph.height) * 100)),
    } : { x: 50, y: 50 };
    props.onTarget?.(target, origin);
  };
  return <section id={props.id} class="syntax-diagram" aria-label={props.label}>
    <div class="syntax-diagram-heading"><strong>{props.label}</strong><span>{props.subtitle}</span></div>
    <div class="syntax-diagram-scroll">
      <svg role="img" aria-label={props.label}
          width={layout().width + 24} height={layout().height + 24}
          viewBox={`0 0 ${layout().width + 24} ${layout().height + 24}`}>
        <g transform="translate(12 12)">
          <For each={layout().paths}>{path => <path class="syntax-rail" d={path}/>}</For>
          <For each={layout().shapes}>{shape => <g class={`syntax-node ${shape.kind} ${shape.target ? "linked" : ""}`}
            role={shape.target ? "link" : undefined} tabIndex={shape.target ? 0 : undefined}
            onClick={event => { if (shape.target) follow(shape.target, event.currentTarget); }}
            onKeyDown={event => { if (shape.target && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault(); follow(shape.target, event.currentTarget);
            } }}>
            <rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.kind === "slot" ? 5 : 10}/>
            <text x={shape.x + shape.width / 2} y={shape.y + shape.height / 2} dominant-baseline="central" text-anchor="middle">{shape.label}</text>
          </g>}</For>
        </g>
      </svg>
    </div>
    {props.legend && <p>{props.legend}</p>}
  </section>;
}

export function SyntaxDiagram(props: {
  item: ExplateFunction;
  translate: (key: string) => string;
  onNavigate?: (target: string) => void;
}) {
  const graph = createMemo(() => props.item.syntaxGraph ? modelSyntax(props.item.syntaxGraph) : undefined);
  const argumentsGraph = createMemo(() => props.item.argumentGraph ? modelSyntax(props.item.argumentGraph) : undefined);
  const [zoom, setZoom] = createSignal<"call" | "arguments">("call");
  const [departing, setDeparting] = createSignal<"call" | "arguments" | null>(null);
  const [direction, setDirection] = createSignal<"in" | "out">("in");
  const [origin, setOrigin] = createSignal({ x: 50, y: 50 });
  let transitionTimer: number | undefined;
  const moveTo = (next: "call" | "arguments", at?: { x: number; y: number }) => {
    if (zoom() === next) return;
    if (transitionTimer) window.clearTimeout(transitionTimer);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDeparting(null); setZoom(next); return;
    }
    setDeparting(zoom());
    setDirection(next === "arguments" ? "in" : "out");
    if (at) setOrigin(at);
    setZoom(next);
    transitionTimer = window.setTimeout(() => { setDeparting(null); transitionTimer = undefined; }, 280);
  };
  createEffect(() => {
    props.item.typeSignature; props.item.name;
    if (transitionTimer) window.clearTimeout(transitionTimer);
    setDeparting(null); setZoom("call");
  });
  onCleanup(() => { if (transitionTimer) window.clearTimeout(transitionTimer); });
  const diagram = (level: "call" | "arguments") => level === "arguments"
    ? <Show when={argumentsGraph()}>{node => <SyntaxRailroad node={node()} label={props.translate("parameterOrder")}
        legend={props.translate("parameterOrderHelp")}/>}</Show>
    : <Show when={graph()}>{node => <SyntaxRailroad node={node()} label={props.translate("syntax")}
        subtitle={props.translate(props.item.syntaxGraphOrigin === "shared" ? "sharedCallForm" : "specialForm")}
        legend={props.translate("syntaxGraphLegend")}
        onTarget={(target, at) => target === "arguments" && argumentsGraph() ? moveTo("arguments", at) : props.onNavigate?.(target)}/>}</Show>;
  return <div class="syntax-explorer">
    <nav class="syntax-breadcrumb" aria-label={props.translate("syntax")}>
      <button onClick={() => moveTo("call")}>{props.item.name}</button>
      <Show when={zoom() === "arguments"}><ChevronRight size={14}/><strong>{props.translate("arguments")}</strong></Show>
    </nav>
    <div class="syntax-zoom-stage" style={`--zoom-x:${origin().x}%;--zoom-y:${origin().y}%`}>
      <Show when={departing()}>{old => <div class={`syntax-zoom-layer leaving ${direction()}`}>{diagram(old())}</div>}</Show>
      <div class={`syntax-zoom-layer ${departing() ? `entering ${direction()}` : ""}`}>{diagram(zoom())}</div>
    </div>
  </div>;
}
