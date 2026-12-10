import { createEffect, onCleanup, onMount } from "solid-js";
import { EditorView, Decoration, MatchDecorator, ViewPlugin } from "@codemirror/view";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { html } from "@codemirror/lang-html";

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
  { tag: tags.tagName, color: "#91c7eb" },
  { tag: tags.attributeName, color: "#e6bf87" },
  { tag: tags.string, color: "#a7d6a4" },
  { tag: tags.comment, color: "#71869b", fontStyle: "italic" },
  { tag: tags.angleBracket, color: "#8eacc3" },
  { tag: tags.keyword, color: "#d2a7e6" }
]);

const editorTheme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "#0e1722", color: "#e9f2f7" },
  ".cm-scroller": { fontFamily: '"JetBrains Mono Variable", ui-monospace, monospace', fontSize: "12px", lineHeight: "1.65" },
  ".cm-content": { padding: "13px 15px", caretColor: "#a8e7ed" },
  ".cm-line": { padding: "0" },
  ".cm-gutters": { backgroundColor: "#101b28", color: "#657b90", borderRight: "1px solid #243447" },
  ".cm-activeLine": { backgroundColor: "#1c2a3950" },
  ".cm-activeLineGutter": { backgroundColor: "#1c2a39" },
  "&.cm-focused": { outline: "none" },
  ".cm-template-output": { color: "#9de2cf", fontWeight: "600" },
  ".cm-template-comment": { color: "#8296a7", fontStyle: "italic" },
  ".cm-template-instruction": { color: "#e6c382", fontWeight: "600" }
}, { dark: true });

export function SourceEditor(props: { value: string; onChange: (value: string) => void }) {
  let host!: HTMLDivElement;
  let view: EditorView | undefined;

  onMount(() => {
    view = new EditorView({
      doc: props.value,
      parent: host,
      extensions: [basicSetup, html(), syntaxHighlighting(colors), templateHighlight, editorTheme,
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

  onCleanup(() => view?.destroy());
  return <div ref={host} class="source-editor"/>;
}
