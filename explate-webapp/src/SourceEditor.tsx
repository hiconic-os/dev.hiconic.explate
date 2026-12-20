import { createEffect, onCleanup, onMount } from "solid-js";
import { EditorView, Decoration, ViewPlugin, hoverTooltip, keymap, type DecorationSet } from "@codemirror/view";
import { EditorSelection, StateEffect, type Range } from "@codemirror/state";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { html } from "@codemirror/lang-html";
import { acceptCompletion, autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { indentLess } from "@codemirror/commands";
import { setDiagnostics, type Diagnostic } from "@codemirror/lint";
import type { ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import type { ExplateDiagnostic } from "./api";
import { templateRanges } from "./templateSyntax";
import { completionAt, linksIn, type TemplateLink } from "./templateNavigation";
import { EditorParserClient, type ParsedRange } from "./editorParserClient";
import { hoverLines } from "./editorHover";
import { syntaxIndex } from "@dev.hiconic/platescript";

function templateDecorations(view: EditorView, dialect: "classic" | "modern"): DecorationSet {
  const source = view.state.doc.toString();
  const marks: Range<Decoration>[] = [];
  for (const range of templateRanges(source)) {
    const className = range.kind === "output" ? "cm-template-output" : "cm-template-instruction";
    if (dialect === "modern") {
      marks.push(Decoration.mark({ class: className }).range(range.from - 2, range.from));
      if (range.to < source.length) marks.push(Decoration.mark({ class: className }).range(range.to, range.to + 1));
    } else marks.push(Decoration.mark({ class: className }).range(range.from - 2, Math.min(source.length, range.to + 1)));
  }
  for (const comment of source.matchAll(/#\{[^}]*\}/g))
    marks.push(Decoration.mark({ class: "cm-template-comment" })
      .range(comment.index ?? 0, (comment.index ?? 0) + comment[0].length));
  return Decoration.set(marks, true);
}

function templateHighlight(dialect: () => "classic" | "modern") {
  return ViewPlugin.fromClass(class {
    decorations;
    constructor(view: EditorView) { this.decorations = templateDecorations(view, dialect()); }
    update(update: import("@codemirror/view").ViewUpdate) {
      if (update.docChanged || update.transactions.some(transaction => transaction.effects.some(effect => effect.is(refreshLinks))))
        this.decorations = templateDecorations(update.view, dialect());
    }
  }, { decorations: plugin => plugin.decorations });
}

function linkDecorations(view: EditorView, functions: ExplateFunction[], types: ExplateType[], external: Record<string, string> = {}, dialect: "classic" | "modern" = "classic", rootType?: string, parsed?: ParsedRange[], resolvedLinks?: TemplateLink[]): DecorationSet {
  const source = view.state.doc.toString();
  const decorations: Range<Decoration>[] = [];
  if (dialect === "modern" && parsed) for (const range of parsed)
    for (const span of syntaxIndex(range.expression))
      if (span.range.from >= range.from && span.range.to <= range.to && span.range.to > span.range.from)
        decorations.push(Decoration.mark({ class: `cm-plate-${range.instructionName?.from === span.range.from && range.instructionName?.to === span.range.to ? "instruction" : span.role}` }).range(span.range.from, span.range.to));
  const links = resolvedLinks ?? linksIn(source, functions, external, dialect, types, rootType, parsed);
  if (dialect === "modern") for (const link of links)
    if (link.functionKind === "instruction")
      decorations.push(Decoration.mark({ class: "cm-plate-instruction" }).range(link.from, link.to));
  decorations.push(...links.map(link => Decoration.mark({
    class: link.path ? "cm-path-link-inline" : link.typeSignature ? "cm-type-link-inline" : "cm-function-link-inline",
    attributes: link.declarationFrom !== undefined ? { "data-declaration": String(link.declarationFrom) } : link.path ? { "data-path": link.path } : link.typeSignature ? { "data-type": link.typeSignature } : { "data-function": link.signature ?? "",
      "data-member-receiver": link.memberReceiverPath ?? "",
      "data-function-name": link.functionName ?? "", "data-function-kind": link.functionKind ?? "" }
  }).range(link.from, link.to)));
  return Decoration.set(decorations, true);
}

const refreshLinks = StateEffect.define<void>();
const setLinkDecorations = StateEffect.define<DecorationSet>();

function insertSpaces(view: EditorView): boolean {
  view.dispatch(view.state.update(view.state.changeByRange(range => ({
    changes: { from: range.from, to: range.to, insert: "    " },
    range: EditorSelection.cursor(range.from + 4)
  })), { scrollIntoView: true, userEvent: "input" }));
  return true;
}

function linkHighlight(functions: () => ExplateFunction[], types: () => ExplateType[], bindings: () => Record<string, string>, dialect: () => "classic" | "modern", rootType: () => string | undefined,
    onParsed: (source: string, links: TemplateLink[]) => void) {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    private parser = new EditorParserClient();
    private timer?: ReturnType<typeof setTimeout>;
    private generation = 0;
    private stopped = false;
    constructor(view: EditorView) {
      this.decorations = Decoration.none;
      this.schedule(view);
    }
    private schedule(view: EditorView) {
      const generation = ++this.generation;
      clearTimeout(this.timer);
      this.parser.cancel();
      if (dialect() !== "modern") {
        this.decorations = linkDecorations(view, functions(), types(), bindings(), dialect(), rootType());
        return;
      }
      const source = view.state.doc.toString();
      this.timer = setTimeout(() => {
        void this.parser.links(source).then(parsed => {
          if (this.stopped || generation !== this.generation || view.state.doc.toString() !== source) return;
          const links = linksIn(source, functions(), bindings(), dialect(), types(), rootType(), parsed);
          onParsed(source, links);
          view.dispatch({ effects: setLinkDecorations.of(linkDecorations(view, functions(), types(), bindings(), dialect(), rootType(), parsed, links)) });
        });
      }, 40);
    }
    update(update: import("@codemirror/view").ViewUpdate) {
      if (update.docChanged) this.decorations = this.decorations.map(update.changes);
      for (const transaction of update.transactions)
        for (const effect of transaction.effects)
          if (effect.is(setLinkDecorations)) { this.decorations = effect.value; return; }
      if (update.docChanged || update.transactions.some(transaction => transaction.effects.some(effect => effect.is(refreshLinks))))
        this.schedule(update.view);
    }
    destroy() { this.stopped = true; clearTimeout(this.timer); this.parser.dispose(); }
  }, { decorations: plugin => plugin.decorations });
}

const colors = HighlightStyle.define([
  { tag: tags.tagName, color: "var(--cm-tag)" },
  { tag: tags.attributeName, color: "var(--cm-attribute)" },
  { tag: tags.string, color: "var(--cm-string)" },
  { tag: tags.comment, color: "var(--cm-comment)", fontStyle: "italic" },
  { tag: tags.angleBracket, color: "var(--cm-bracket)" },
  { tag: tags.keyword, color: "var(--cm-keyword)" }
]);

const editorTheme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--editor-bg)", color: "var(--editor-text)" },
  ".cm-scroller": { fontFamily: '"JetBrains Mono Variable", ui-monospace, monospace', fontSize: "14px", lineHeight: "1.65" },
  ".cm-content": { padding: "13px 15px", caretColor: "var(--editor-caret)" },
  ".cm-cursor": { borderLeft: "2px solid var(--editor-caret)" },
  ".cm-line": { padding: "0" },
  ".cm-gutters": { backgroundColor: "var(--editor-gutter)", color: "var(--muted)", borderRight: "1px solid var(--border)" },
  ".cm-activeLine": { backgroundColor: "transparent", boxShadow: "inset 3px 0 var(--cm-active-marker)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--cm-active)" },
  "&.cm-focused": { outline: "none" },
  ".cm-template-output": { color: "var(--cm-output)", fontWeight: "600" },
  ".cm-template-comment": { color: "var(--cm-comment)", fontStyle: "italic" },
  ".cm-template-instruction": { color: "var(--cm-instruction)", fontWeight: "600" },
  ".cm-plate-keyword, .cm-plate-boolean, .cm-plate-null": { color: "var(--cm-keyword)", fontWeight: "600" },
  ".cm-plate-declaration, .cm-plate-variable, .cm-plate-property": { color: "var(--cm-output)" },
  ".cm-plate-function, .cm-plate-member": { color: "var(--cm-instruction)", fontWeight: "600" },
  ".cm-plate-instruction": { color: "var(--cm-instruction)", fontWeight: "700" },
  ".cm-plate-operator": { color: "var(--cm-keyword)" },
  ".cm-plate-type": { color: "var(--cm-tag)", fontWeight: "600" },
  ".cm-plate-enum, .cm-plate-argument, .cm-plate-number": { color: "var(--cm-attribute)" },
  ".cm-plate-string": { color: "var(--cm-string)" }
});

const list = <T,>(value: Iterable<T> | null | undefined): T[] => value ? Array.from(value) : [];

function locateError(doc: string, message: string, dialect: "classic" | "modern"): Diagnostic[] {
  if (!message) return [];
  const lineColumn = message.match(/\bline\s+(\d+)(?:[, ]+column\s+(\d+))?/i);
  if (lineColumn) {
    const lines = doc.split("\n");
    const line = Number(lineColumn[1]) - 1;
    if (line >= 0 && line < lines.length) {
      const start = lines.slice(0, line).reduce((sum, item) => sum + item.length + 1, 0);
      const from = Math.min(doc.length, start + Math.max(0, Number(lineColumn[2] ?? 1) - 1));
      return [{ from, to: Math.min(doc.length, from + 1), severity: "error", message }];
    }
  }
  const pattern = dialect === "classic" ? message.match(/(?:Malformed pattern|Invalid pattern)\s+["']([^"']+)["']/i)?.[1] : undefined;
  if (pattern) {
    const from = doc.indexOf(pattern);
    if (from >= 0) return [{ from, to: from + pattern.length, severity: "error", message }];
  }
  return [];
}

export function SourceEditor(props: { value: string; onChange: (value: string) => void; theme: "dark" | "light"; error: string;
  dialect?: "classic" | "modern";
  diagnostics: ExplateDiagnostic[]; rootType?: string; modelTypes?: ExplateType[]; functions?: ExplateFunction[];
  bindings?: Record<string, string>;
  resolveType?: (signature: string) => Promise<ExplateType>; onJump?: (path: string) => void;
  onFunctionJump?: (signature: string, name?: string, kind?: string) => void;
  onTypeJump?: (signature: string) => void }) {
  let host!: HTMLDivElement;
  let view: EditorView | undefined;
  let hoverLinks: { source: string; links: TemplateLink[] } | undefined;
  const completionParser = new EditorParserClient();
  let pointerInside = false;
  const modifierDown = (event: KeyboardEvent) => {
    if (pointerInside && (event.key === "Control" || event.key === "Meta")) host.classList.add("mod-link");
  };
  const modifierUp = (event: KeyboardEvent) => {
    if (event.key === "Control" || event.key === "Meta") host.classList.remove("mod-link");
  };

  async function completions(context: CompletionContext) {
    let parsed;
    if ((props.dialect ?? "classic") === "modern") {
      const active = templateRanges(context.state.doc.toString().slice(0, context.pos)).at(-1);
      if (active && active.to === context.pos && active.opening !== "%(") {
        completionParser.cancel();
        parsed = await completionParser.completion(context.state.doc.sliceString(active.from, context.pos), active.from);
        if (context.aborted) return null;
      }
    }
    const result = await completionAt(context.state.doc.toString(), context.pos, props.rootType,
      list(props.modelTypes), list(props.functions), props.resolveType, props.bindings, props.dialect ?? "classic", parsed);
    return result ?? null;
  }

  onMount(() => {
    window.addEventListener("keydown", modifierDown);
    window.addEventListener("keyup", modifierUp);
    view = new EditorView({
      doc: props.value,
      parent: host,
      extensions: [basicSetup, html(), syntaxHighlighting(colors), templateHighlight(() => props.dialect ?? "classic"),
        linkHighlight(() => list(props.functions), () => list(props.modelTypes), () => props.bindings ?? {}, () => props.dialect ?? "classic", () => props.rootType,
          (source, links) => { hoverLinks = { source, links }; }), editorTheme,
        hoverTooltip((view, position) => {
          const source = view.state.doc.toString();
          if (!hoverLinks || hoverLinks.source !== source) return null;
          const link = hoverLinks.links.find(item => position >= item.from && position < item.to);
          if (!link) return null;
          const lines = hoverLines(link, source.slice(link.from, link.to), props.rootType, list(props.modelTypes), list(props.functions));
          if (!lines.length) return null;
          return { pos: link.from, end: link.to, above: true, create() {
            const dom = document.createElement("div"); dom.className = "plate-symbol-tooltip";
            for (const [index, line] of lines.entries()) {
              const row = document.createElement(index ? "div" : "strong"); row.textContent = line; dom.append(row);
            }
            return { dom };
          } };
        }),
        autocompletion({ override: [completions] }), keymap.of([
          { key: "Tab", run: view => acceptCompletion(view) || insertSpaces(view) },
          { key: "Shift-Tab", run: indentLess },
        ]),
        EditorView.domEventHandlers({
          pointermove: event => { pointerInside = true; host.classList.toggle("mod-link", event.ctrlKey || event.metaKey); return false; },
          pointerleave: () => { pointerInside = false; host.classList.remove("mod-link"); return false; },
          click: event => {
            if (!event.ctrlKey && !event.metaKey) return false;
            const target = event.target as HTMLElement;
            const declaration = target.closest<HTMLElement>("[data-declaration]")?.dataset.declaration;
            if (declaration !== undefined) {
              const from = Number(declaration);
              view?.dispatch({ selection: { anchor: from }, scrollIntoView: true });
              view?.focus();
              event.preventDefault(); return true;
            }
            const path = target.closest<HTMLElement>(".cm-path-link-inline")?.dataset.path;
            if (path) props.onJump?.(path);
            else {
              const type = target.closest<HTMLElement>(".cm-type-link-inline")?.dataset.type;
              if (type) { props.onTypeJump?.(type); event.preventDefault(); return true; }
              const functionLink = target.closest<HTMLElement>(".cm-function-link-inline");
              let signature = functionLink?.dataset.function;
              const receiver = functionLink?.dataset.memberReceiver;
              if (!signature && receiver && props.resolveType) {
                void (async () => {
                  let type = props.modelTypes?.find(item => item.signature === props.rootType)
                    ?? (props.rootType ? await props.resolveType!(props.rootType) : undefined);
                  for (const part of receiver.split(".").slice(1)) {
                    const property = list<ExplateProperty>(type?.properties).find(item => item.name === part);
                    type = property ? await props.resolveType!(property.typeSignature) : undefined;
                  }
                  signature = list<ExplateFunction>(type?.memberFunctions).find(item =>
                    item.name === functionLink?.dataset.functionName || item.operatorSymbol === functionLink?.dataset.functionName)?.typeSignature;
                  if (signature) props.onFunctionJump?.(signature, functionLink?.dataset.functionName, "member");
                })();
              } else if (signature) props.onFunctionJump?.(signature, functionLink?.dataset.functionName, functionLink?.dataset.functionKind);
              else return false;
            }
            event.preventDefault(); return true;
          }
        }),
        EditorView.lineWrapping,
        EditorView.updateListener.of(update => {
          if (update.docChanged) props.onChange(update.state.doc.toString());
        })]
    });
  });

  createEffect(() => {
    const source = props.value;
    if (view && view.state.doc.toString() !== source)
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } });
  });

  createEffect(() => {
    props.functions; props.modelTypes; props.bindings; props.dialect; props.rootType;
    view?.dispatch({ effects: refreshLinks.of() });
  });

  createEffect(() => {
    const message = props.error;
    const source = props.value;
    const server = props.diagnostics.map(item => ({
      from: Math.min(source.length, Math.max(0, item.from)),
      to: Math.min(source.length, Math.max(item.from + 1, item.to)),
      severity: "error" as const, message: item.message
    }));
    if (view) view.dispatch(setDiagnostics(view.state, server.length ? server : locateError(source, message, props.dialect ?? "classic")));
  });

  onCleanup(() => { completionParser.dispose(); window.removeEventListener("keydown", modifierDown); window.removeEventListener("keyup", modifierUp); view?.destroy(); });
  return <div ref={host} class="source-editor"/>;
}
