import { createEffect, createSignal, onCleanup } from "solid-js";
import { SourceEditor } from "./SourceEditor";
import { templateRanges } from "./templateSyntax";
import type { ExplateFunction, ExplateType } from "@dev.hiconic/explate_explate-api-model";

type Unit = "tr" | "td" | "li";
type Editing = { kind: "repeat" | "group"; value: string; target?: HTMLElement };

const blockTags = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "CAPTION", "DD", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL"]);

export function WysiwygEditor(props: {
  value: string; onChange: (value: string) => void; theme: "dark" | "light";
  rootType?: string; modelTypes: ExplateType[]; functions: ExplateFunction[];
  resolveType?: (signature: string) => Promise<ExplateType>;
  onJump?: (path: string) => void; onFunctionJump?: (signature: string) => void;
  label: (key: string) => string;
}) {
  let frame!: HTMLIFrameElement;
  let currentSource = "";
  let selectedNode: Node | null = null;
  const [editing, setEditing] = createSignal<Editing>();
  const [draft, setDraft] = createSignal("");
  const [selectedUnit, setSelectedUnit] = createSignal<Unit>();
  const [message, setMessage] = createSignal("");

  const doc = () => frame?.contentDocument;
  const unitAt = (node: Node | null, kind: Unit): HTMLElement | null => {
    const element = node?.nodeType === 1 ? node as Element : node?.parentElement;
    return element?.closest(kind) as HTMLElement | null;
  };
  const chosenUnit = (): HTMLElement | null => {
    const kind = selectedUnit();
    return kind ? unitAt(selectedNode, kind) : null;
  };

  function serialize(): string {
    const body = doc()?.body;
    if (!body) return currentSource;
    const clone = body.cloneNode(true) as HTMLElement;
    const markers: string[] = [];
    const protect = (nodes: Text[]) => {
      const source = nodes.map(node => node.data).join("");
      const ranges = templateRanges(source).filter(range => range.to < source.length && source[range.to] === (range.kind === "output" ? "}" : ")"));
      const offsets: number[] = [];
      let offset = 0;
      for (const node of nodes) { offsets.push(offset); offset += node.data.length; }
      for (const range of ranges.reverse()) {
        const from = range.from - 2;
        const to = range.to + 1;
        const token = `EXPLATE_EDITOR_TOKEN_${markers.length}_END`;
        markers.push(source.slice(from, to));
        for (let index = nodes.length - 1; index >= 0; index--) {
          const start = offsets[index];
          const end = start + nodes[index].data.length;
          if (end <= from || start >= to) continue;
          const left = Math.max(0, from - start);
          const right = Math.min(nodes[index].data.length, to - start);
          nodes[index].data = nodes[index].data.slice(0, left) + (start <= from && from < end ? token : "") + nodes[index].data.slice(right);
          if (!nodes[index].data) {
            let parent = nodes[index].parentElement;
            nodes[index].remove();
            while (parent && !blockTags.has(parent.tagName) && !parent.childNodes.length) {
              const next = parent.parentElement;
              parent.remove();
              parent = next;
            }
          }
        }
      }
    };
    const walk = (element: Element) => {
      let text: Text[] = [];
      const flush = () => { if (text.length) protect(text); text = []; };
      const visit = (node: Node) => {
        if (node.nodeType === 3) { text.push(node as Text); return; }
        if (node.nodeType !== 1) return;
        const child = node as Element;
        if (child.matches("script,style")) { flush(); return; }
        if (blockTags.has(child.tagName)) { flush(); walk(child); return; }
        for (const nested of child.childNodes) visit(nested);
      };
      for (const child of element.childNodes) visit(child);
      flush();
    };
    walk(clone);
    let html = clone.innerHTML;
    markers.forEach((marker, index) => { html = html.replace(`EXPLATE_EDITOR_TOKEN_${index}_END`, marker); });
    return html;
  }

  function emit() {
    const value = serialize();
    currentSource = value;
    props.onChange(value);
  }

  function load(value: string) {
    const document = doc();
    if (!document?.body) return;
    document.documentElement.dataset.theme = props.theme;
    document.body.innerHTML = value;
    document.body.contentEditable = "true";
    currentSource = value;
  }

  function select() {
    const selection = doc()?.getSelection();
    if (!selection?.anchorNode) return;
    selectedNode = selection.anchorNode;
    const available = (["td", "tr", "li"] as Unit[]).filter(kind => unitAt(selectedNode, kind));
    setSelectedUnit(previous => previous && available.includes(previous) ? previous : available[0]);
  }

  function editSelectedLoop() {
    const element = selectedNode?.nodeType === 1 ? selectedNode as Element : selectedNode?.parentElement;
    const control = element?.closest<HTMLElement>("[data-explate-repeat],[data-explate-open]");
    if (!control) return;
    const repeat = control.hasAttribute("data-explate-repeat");
    const value = control.dataset.explateRepeat ?? control.dataset.explateOpen ?? "";
    setEditing({ kind: repeat ? "repeat" : "group", target: control, value });
    setDraft(`%(${repeat ? "for-each " : ""}${value})`);
    setMessage("");
  }

  function start(kind: "repeat" | "group") {
    const target = chosenUnit();
    if (!target) { setMessage(props.label("wysiwygSelectUnit")); return; }
    const value = "%(for-each input.items item)";
    setEditing({ kind, target, value });
    setDraft(value);
    setMessage("");
  }

  function scaffold(target: HTMLElement, attribute: string, value: string): HTMLElement {
    const document = target.ownerDocument;
    const unit = document.createElement(target.tagName.toLowerCase());
    unit.setAttribute(attribute, value);
    if (unit.tagName === "TR") {
      const cell = document.createElement("td");
      cell.colSpan = Math.max(1, target.querySelectorAll(":scope > td, :scope > th").length);
      cell.textContent = attribute === "data-explate-open" ? props.label("wysiwygLoopStart") : props.label("wysiwygLoopEnd");
      unit.append(cell);
    } else unit.textContent = attribute === "data-explate-open" ? props.label("wysiwygLoopStart") : props.label("wysiwygLoopEnd");
    return unit;
  }

  function save() {
    const edit = editing();
    if (!edit?.target) return;
    const text = draft().trim();
    const match = /^%\((for-each\s+[\s\S]+)\)$/.exec(text);
    if (!match) { setMessage(props.label("wysiwygInvalidLoop")); return; }
    if (edit.kind === "repeat") edit.target.setAttribute("data-explate-repeat", match[1].slice("for-each ".length));
    else if (edit.target.hasAttribute("data-explate-open")) edit.target.setAttribute("data-explate-open", match[1]);
    else {
      edit.target.before(scaffold(edit.target, "data-explate-open", match[1]));
      edit.target.after(scaffold(edit.target, "data-explate-close", "end"));
    }
    setEditing(undefined);
    emit();
  }

  function insertExpression() {
    const document = doc();
    const selection = document?.getSelection();
    if (!document || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!document.body.contains(range.startContainer)) return;
    const marker = document.createTextNode("${input}");
    range.deleteContents();
    range.insertNode(marker);
    range.setStart(marker, 2);
    range.setEnd(marker, 7);
    selection.removeAllRanges();
    selection.addRange(range);
    emit();
  }

  function format(command: string, value?: string) {
    const document = doc();
    if (!document) return;
    document.execCommand(command, false, value);
    emit();
  }

  function insertTable() {
    const document = doc();
    const selection = document?.getSelection();
    if (!document || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!document.body.contains(range.startContainer)) return;
    const table = document.createElement("table");
    const body = document.createElement("tbody");
    table.append(body);
    for (let row = 0; row < 2; row++) {
      const tr = document.createElement("tr");
      for (let column = 0; column < 2; column++) {
        const cell = document.createElement("td");
        cell.append(document.createElement("br"));
        tr.append(cell);
      }
      body.append(tr);
    }
    range.deleteContents();
    range.insertNode(table);
    const first = table.querySelector("td");
    if (first) {
      const caret = document.createRange();
      caret.selectNodeContents(first);
      caret.collapse(true);
      selection.removeAllRanges();
      selection.addRange(caret);
    }
    emit();
  }

  createEffect(() => {
    const value = props.value;
    if (doc()?.body && value !== currentSource) load(value);
  });
  createEffect(() => { if (doc()?.documentElement) doc()!.documentElement.dataset.theme = props.theme; });
  const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setEditing(undefined); };
  window.addEventListener("keydown", onKey);
  onCleanup(() => window.removeEventListener("keydown", onKey));

  return <div class="wysiwyg-editor">
    <div class="wysiwyg-toolbar">
      <button title={props.label("wysiwygBold")} onPointerDown={event => event.preventDefault()} onClick={() => format("bold")}><strong>B</strong></button>
      <button title={props.label("wysiwygItalic")} onPointerDown={event => event.preventDefault()} onClick={() => format("italic")}><em>I</em></button>
      <button title={props.label("wysiwygUnderline")} onPointerDown={event => event.preventDefault()} onClick={() => format("underline")}><u>U</u></button>
      <button title={props.label("wysiwygHeading")} onPointerDown={event => event.preventDefault()} onClick={() => format("formatBlock", "h2")}>H2</button>
      <button title={props.label("wysiwygBullets")} onPointerDown={event => event.preventDefault()} onClick={() => format("insertUnorderedList")}>• ≡</button>
      <button title={props.label("wysiwygNumbers")} onPointerDown={event => event.preventDefault()} onClick={() => format("insertOrderedList")}>1. ≡</button>
      <button title={props.label("wysiwygTable")} onPointerDown={event => event.preventDefault()} onClick={insertTable}>▦</button>
      <span class="wysiwyg-toolbar-separator"/>
      <button onPointerDown={event => event.preventDefault()} onClick={insertExpression}>{props.label("wysiwygExpression")}</button>
      <button onPointerDown={event => event.preventDefault()} onClick={() => start("repeat")} disabled={!selectedUnit()}>{props.label("wysiwygRepeat")}</button>
      <button onPointerDown={event => event.preventDefault()} onClick={() => start("group")} disabled={!selectedUnit()}>{props.label("wysiwygGroup")}</button>
      <button onPointerDown={event => event.preventDefault()} onClick={editSelectedLoop}>{props.label("wysiwygEditLoop")}</button>
      <span class="wysiwyg-unit-chooser">
        {(["tr", "td", "li"] as Unit[]).map(unit => <button class={selectedUnit() === unit ? "active" : ""} disabled={!unitAt(selectedNode, unit)} onPointerDown={event => event.preventDefault()} onClick={() => setSelectedUnit(unit)}>{`<${unit}>`}</button>)}
      </span>
      <span>{selectedUnit() ? `<${selectedUnit()}>` : props.label("wysiwygSelectUnit")}</span>
    </div>
    <iframe ref={frame} title={props.label("wysiwygTitle")} sandbox="allow-same-origin" srcdoc={'<!doctype html><html><head><meta charset="utf-8"><style>html{font:15px/1.6 system-ui,sans-serif;background:#fff;color:#23303b}html[data-theme=dark]{background:#182431;color:#ecf0f3}body{min-height:100vh;margin:0;padding:20px;outline:none}table{border-collapse:collapse}td,th{border:1px solid #87939b;padding:6px 10px}li{padding:2px 4px}[data-explate-marker]{background:#e5f4e9;color:#125a44;border-radius:4px;padding:1px 3px;cursor:pointer}html[data-theme=dark] [data-explate-marker]{background:#244a42;color:#adf0cc}[data-explate-repeat]{outline:2px dashed #328f86;outline-offset:2px}[data-explate-open],[data-explate-close]{background:#f6e8cd;color:#674915;outline:1px dashed #af873d}html[data-theme=dark] [data-explate-open],html[data-theme=dark] [data-explate-close]{background:#4b3b26;color:#ffe0a2}</style></head><body></body></html>'}
      onLoad={() => {
        const document = doc();
        if (!document) return;
        load(props.value);
        document.addEventListener("selectionchange", select);
        document.body.addEventListener("input", emit);
        document.body.addEventListener("click", select);
        document.body.addEventListener("blur", () => { if (!editing()) emit(); }, true);
      }}/>
    {message() && <div class="wysiwyg-message">{message()}</div>}
    {editing() && <div class="wysiwyg-dialog-backdrop"><div class="wysiwyg-dialog" role="dialog" aria-modal="true" aria-label={props.label("wysiwygEdit")}>
      <h3>{props.label("wysiwygEdit")}</h3>
      <div class="wysiwyg-dialog-editor"><SourceEditor value={draft()} onChange={setDraft} theme={props.theme} error="" diagnostics={[]} rootType={props.rootType} modelTypes={props.modelTypes} functions={props.functions} resolveType={props.resolveType} onJump={props.onJump} onFunctionJump={props.onFunctionJump}/></div>
      {message() && <p class="wysiwyg-message">{message()}</p>}
      <div class="wysiwyg-dialog-actions"><button onClick={() => setEditing(undefined)}>{props.label("wysiwygCancel")}</button><button class="primary" onClick={save}>{props.label("wysiwygApply")}</button></div>
    </div></div>}
  </div>;
}
