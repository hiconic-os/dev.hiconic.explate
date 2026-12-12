import { createEffect, onCleanup, onMount } from "solid-js";
import { EditorView, Decoration, MatchDecorator, ViewPlugin, keymap, type DecorationSet } from "@codemirror/view";
import { StateEffect, type Range } from "@codemirror/state";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { html } from "@codemirror/lang-html";
import { acceptCompletion, autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { setDiagnostics, type Diagnostic } from "@codemirror/lint";
import type { ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import type { ExplateDiagnostic } from "./api";
import { functionReferences, templateRanges, unquoted } from "./templateSyntax";

const templateMatcher = new MatchDecorator({
  regexp: /\$\{[^}]*\}|#\{[^}]*\}|%\([^)]*\)/g,
  decoration: match => Decoration.mark({ class: match[0].startsWith("${") ? "cm-template-output" :
    match[0].startsWith("#{") ? "cm-template-comment" : "cm-template-instruction" })
});

const templateHighlight = ViewPlugin.fromClass(class {
  decorations;
  constructor(view: EditorView) { this.decorations = templateMatcher.createDeco(view); }
  update(update: import("@codemirror/view").ViewUpdate) {
    this.decorations = templateMatcher.updateDeco(update, this.decorations);
  }
}, { decorations: plugin => plugin.decorations });

// Resolve local names against the instruction blocks that enclose this position.
function bindingsAt(source: string, position: number, external: Record<string, string> = {}): Map<string, string> {
  const scopes: Map<string, string>[] = [new Map([["input", "input"], ...Object.entries(external)])];
  for (const range of templateRanges(source.slice(0, position))) {
    if (range.kind !== "instruction" || range.to >= position) continue;
    const code = unquoted(source.slice(range.from, range.to)).trim();
    if (/^end\b/.test(code)) { if (scopes.length > 1) scopes.pop(); continue; }
    const outer = (name: string) => {
      for (let index = scopes.length - 1; index >= 0; index--) {
        const path = scopes[index].get(name);
        if (path) return path;
      }
      return undefined;
    };
    const loop = code.match(/^for-each\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s+([A-Za-z_]\w*)\s*$/);
    if (loop) {
      const [root, ...parts] = loop[1].split(".");
      const base = outer(root);
      scopes.push(new Map(base ? [[loop[2], [base, ...parts].join(".")]] : []));
    } else if (/^(?:if|for-each-entry)\b/.test(code)) {
      scopes.push(new Map());
    }
  }
  return new Map(scopes.flatMap(scope => [...scope]));
}

function canonicalPath(path: string, bindings: Map<string, string>): string | undefined {
  const [root, ...parts] = path.split(".");
  const base = bindings.get(root);
  return base ? [base, ...parts].join(".") : undefined;
}

function linkDecorations(view: EditorView, functions: ExplateFunction[], external: Record<string, string> = {}): DecorationSet {
  const source = view.state.doc.toString();
  const decorations: Range<Decoration>[] = [];
  const functionRanges = functionReferences(source, functions);
  for (const reference of functionRanges) {
    decorations.push(Decoration.mark({ class: "cm-function-link-inline",
      attributes: { "data-function": reference.signature } }).range(reference.from, reference.to));
  }
  for (const range of templateRanges(source)) {
    const code = unquoted(source.slice(range.from, range.to));
    const bindings = bindingsAt(source, range.from - 2, external);
    for (const match of code.matchAll(/\b[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\b/g)) {
      const offset = match.index ?? 0;
      if (code[offset - 1] === ".") continue;
      const wordFrom = range.from + offset;
      if (functionRanges.some(item => wordFrom >= item.from && wordFrom < item.to)) continue;
      if (!canonicalPath(match[0], bindings)) continue;
      let segmentFrom = range.from + offset;
      const parts = match[0].split(".");
      for (let index = 0; index < parts.length; index++) {
        const segment = parts[index];
        const path = canonicalPath(parts.slice(0, index + 1).join("."), bindings);
        decorations.push(Decoration.mark({ class: "cm-path-link-inline",
          attributes: { "data-path": path! } }).range(segmentFrom, segmentFrom + segment.length));
        segmentFrom += segment.length + 1;
      }
    }
  }
  return Decoration.set(decorations, true);
}

const refreshLinks = StateEffect.define<void>();

function linkHighlight(functions: () => ExplateFunction[], bindings: () => Record<string, string>) {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = linkDecorations(view, functions(), bindings()); }
    update(update: import("@codemirror/view").ViewUpdate) {
      if (update.docChanged || update.transactions.some(transaction => transaction.effects.some(effect => effect.is(refreshLinks))))
        this.decorations = linkDecorations(update.view, functions(), bindings());
    }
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
  ".cm-template-instruction": { color: "var(--cm-instruction)", fontWeight: "600" }
});

const list = <T,>(value: Iterable<T> | null | undefined): T[] => value ? Array.from(value) : [];
const element = (signature: string) => signature.match(/<([^,>]+)/)?.[1] ?? signature;

function locateError(doc: string, message: string): Diagnostic[] {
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
  const pattern = message.match(/(?:Malformed pattern|Invalid pattern)\s+["']([^"']+)["']/i)?.[1];
  if (pattern) {
    const from = doc.indexOf(pattern);
    if (from >= 0) return [{ from, to: from + pattern.length, severity: "error", message }];
  }
  return [];
}

export function SourceEditor(props: { value: string; onChange: (value: string) => void; theme: "dark" | "light"; error: string;
  diagnostics: ExplateDiagnostic[]; rootType?: string; modelTypes?: ExplateType[]; functions?: ExplateFunction[];
  bindings?: Record<string, string>;
  resolveType?: (signature: string) => Promise<ExplateType>; onJump?: (path: string) => void;
  onFunctionJump?: (signature: string) => void }) {
  let host!: HTMLDivElement;
  let view: EditorView | undefined;
  let pointerInside = false;
  const modifierDown = (event: KeyboardEvent) => {
    if (pointerInside && (event.key === "Control" || event.key === "Meta")) host.classList.add("mod-link");
  };
  const modifierUp = (event: KeyboardEvent) => {
    if (event.key === "Control" || event.key === "Meta") host.classList.remove("mod-link");
  };

  async function completions(context: CompletionContext) {
    const before = context.state.doc.sliceString(0, context.pos);
    const active = templateRanges(before).at(-1);
    if (!active || active.to !== before.length) return null;
    const code = unquoted(before.slice(active.from));
    const path = code.match(/(?:^|[^\w.])([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\.([A-Za-z_]\w*)?$/);
    const canonical = path && canonicalPath(path[1], bindingsAt(context.state.doc.toString(), active.from - 2, props.bindings));
    if (path && canonical) {
      let signature = props.rootType;
      for (const part of canonical.split(".").slice(1)) {
        const type = props.modelTypes?.find(item => item.signature === signature) ??
          (signature && props.resolveType ? await props.resolveType(signature).catch(() => undefined) : undefined);
        signature = element(list<ExplateProperty>(type?.properties).find(item => item.name === part)?.typeSignature ?? "");
      }
      const type = props.modelTypes?.find(item => item.signature === signature) ??
        (signature && props.resolveType ? await props.resolveType(signature).catch(() => undefined) : undefined);
      const options = list<ExplateProperty>(type?.properties).map(item => ({ label: item.name, type: "property", detail: item.typeSignature }));
      return options.length ? { from: context.pos - (path[2]?.length ?? 0), options } : null;
    }
    const call = code.match(/^\s*\(?([\w-]*)$/);
    if (call) {
      const options = list(props.functions).filter(item => (active.kind === "instruction") === (item.kind === "instruction"))
        .map(item => ({ label: item.name, type: "function", detail: item.exampleSyntax }));
      return options.length ? { from: context.pos - call[1].length, options } : null;
    }
    return null;
  }

  onMount(() => {
    window.addEventListener("keydown", modifierDown);
    window.addEventListener("keyup", modifierUp);
    view = new EditorView({
      doc: props.value,
      parent: host,
      extensions: [basicSetup, html(), syntaxHighlighting(colors), templateHighlight,
        linkHighlight(() => list(props.functions), () => props.bindings ?? {}), editorTheme,
        autocompletion({ override: [completions] }), keymap.of([{ key: "Tab", run: acceptCompletion }]),
        EditorView.domEventHandlers({
          pointermove: event => { pointerInside = true; host.classList.toggle("mod-link", event.ctrlKey || event.metaKey); return false; },
          pointerleave: () => { pointerInside = false; host.classList.remove("mod-link"); return false; },
          click: event => {
            if (!event.ctrlKey && !event.metaKey) return false;
            const target = event.target as HTMLElement;
            const path = target.closest<HTMLElement>(".cm-path-link-inline")?.dataset.path;
            if (path) props.onJump?.(path);
            else {
              const signature = target.closest<HTMLElement>(".cm-function-link-inline")?.dataset.function;
              if (!signature) return false;
              props.onFunctionJump?.(signature);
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
    props.functions; props.bindings;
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
    if (view) view.dispatch(setDiagnostics(view.state, server.length ? server : locateError(source, message)));
  });

  onCleanup(() => { window.removeEventListener("keydown", modifierDown); window.removeEventListener("keyup", modifierUp); view?.destroy(); });
  return <div ref={host} class="source-editor"/>;
}
