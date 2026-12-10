import { createEffect, onCleanup, onMount } from "solid-js";
import { EditorView, Decoration, MatchDecorator, ViewPlugin, hoverTooltip } from "@codemirror/view";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { html } from "@codemirror/lang-html";
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { setDiagnostics, type Diagnostic } from "@codemirror/lint";
import type { ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import type { ExplateDiagnostic } from "./api";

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
  ".cm-activeLine": { backgroundColor: "var(--cm-active)" },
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
  diagnostics: ExplateDiagnostic[]; rootType?: string; modelTypes?: ExplateType[]; functions?: ExplateFunction[]; onJump?: (path: string) => void }) {
  let host!: HTMLDivElement;
  let view: EditorView | undefined;

  function completions(context: CompletionContext) {
    const before = context.state.doc.sliceString(Math.max(0, context.pos - 160), context.pos);
    const path = before.match(/\$\{\s*(input(?:\.[A-Za-z_]\w*)*)\.([A-Za-z_]\w*)?$/);
    if (path) {
      let signature = props.rootType;
      for (const part of path[1].split(".").slice(1)) {
        const type = props.modelTypes?.find(item => item.signature === signature);
        signature = element(list<ExplateProperty>(type?.properties).find(item => item.name === part)?.typeSignature ?? "");
      }
      const type = props.modelTypes?.find(item => item.signature === signature);
      const options = list<ExplateProperty>(type?.properties).map(item => ({ label: item.name, type: "property", detail: item.typeSignature }));
      return options.length ? { from: context.pos - (path[2]?.length ?? 0), options } : null;
    }
    const call = before.match(/(?:\$\{|%\()\s*\(?([\w-]*)$/);
    if (call) {
      const instruction = before.lastIndexOf("%(") > before.lastIndexOf("${");
      const options = list(props.functions).filter(item => instruction === (item.kind === "instruction"))
        .map(item => ({ label: item.name, type: "function", detail: item.exampleSyntax }));
      return options.length ? { from: context.pos - call[1].length, options } : null;
    }
    return null;
  }

  const expressionTooltip = hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos);
    const matches = [...line.text.matchAll(/\$\{(input(?:\.[A-Za-z_]\w*)+)\}/g)];
    const match = matches.find(item => line.from + item.index! <= pos && pos <= line.from + item.index! + item[0].length);
    if (!match) return null;
    return { pos: line.from + match.index!, end: line.from + match.index! + match[0].length, create: () => {
      const dom = document.createElement("button");
      dom.className = "cm-path-link";
      dom.textContent = `↗ ${match[1]}`;
      dom.onclick = () => props.onJump?.(match[1]);
      return { dom };
    } };
  });

  onMount(() => {
    view = new EditorView({
      doc: props.value,
      parent: host,
      extensions: [basicSetup, html(), syntaxHighlighting(colors), templateHighlight, editorTheme,
        autocompletion({ override: [completions] }), expressionTooltip,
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
    const message = props.error;
    const source = props.value;
    const server = props.diagnostics.map(item => ({
      from: Math.min(source.length, Math.max(0, item.from)),
      to: Math.min(source.length, Math.max(item.from + 1, item.to)),
      severity: "error" as const, message: item.message
    }));
    if (view) view.dispatch(setDiagnostics(view.state, server.length ? server : locateError(source, message)));
  });

  onCleanup(() => view?.destroy());
  return <div ref={host} class="source-editor"/>;
}
