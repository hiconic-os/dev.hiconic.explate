import { createEffect, createSignal } from "solid-js";
import { templateRanges } from "./templateSyntax";
import { completionAt, linksIn, type TemplateCompletion, type TemplateLink } from "./templateNavigation";
import { editableTextMap, textOffset, textRange } from "./editableTextMap";
import type { ExplateFunction, ExplateType } from "@dev.hiconic/explate_explate-api-model";

type Unit = "tr" | "td" | "li";

const blockTags = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "CAPTION", "DD", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL"]);

export function WysiwygEditor(props: {
  value: string; onChange: (value: string) => void; theme: "dark" | "light";
  dialect?: "classic" | "modern";
  rootType?: string; modelTypes: ExplateType[]; functions: ExplateFunction[];
  resolveType?: (signature: string) => Promise<ExplateType>;
  onJump?: (path: string) => void; onFunctionJump?: (signature: string, name?: string, kind?: string) => void;
  label: (key: string) => string;
}) {
  let host!: HTMLDivElement;
  let frame!: HTMLIFrameElement;
  let currentSource = "";
  let selectedNode: Node | null = null;
  let completionRequest = 0;
  let hoveredLink: TemplateLink | undefined;
  const [selectedUnit, setSelectedUnit] = createSignal<Unit>();
  const [message, setMessage] = createSignal("");
  const [completion, setCompletion] = createSignal<{ result: TemplateCompletion; to: number; left: number; top: number }>();
  const [linkMark, setLinkMark] = createSignal<{ left: number; top: number; width: number; height: number }>();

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
      const ranges = templateRanges(source).filter(range => range.to < source.length && source[range.to] === (range.opening === "%(" ? ")" : "}"));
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
    document.body.spellcheck = false;
    currentSource = value;
    setCompletion(undefined);
    setLinkMark(undefined);
  }

  function point(range: Range) {
    const rect = range.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    return { left: frameRect.left - hostRect.left + rect.left, top: frameRect.top - hostRect.top + rect.bottom };
  }

  async function updateCompletion() {
    const document = doc();
    const selection = document?.getSelection();
    if (!document?.body || !selection?.rangeCount || !selection.isCollapsed || !selection.anchorNode) {
      setCompletion(undefined); return;
    }
    const map = editableTextMap(document.body);
    const to = textOffset(map, selection.anchorNode, selection.anchorOffset);
    if (to === undefined) { setCompletion(undefined); return; }
    const request = ++completionRequest;
    const result = await completionAt(map.source, to, props.rootType, props.modelTypes, props.functions, props.resolveType, {}, props.dialect ?? "classic");
    if (request !== completionRequest) return;
    if (!result) { setCompletion(undefined); return; }
    const caret = selection.getRangeAt(0).cloneRange();
    const anchor = point(caret);
    setCompletion({ result, to,
      left: Math.max(4, Math.min(anchor.left, host.clientWidth - Math.min(390, host.clientWidth * .85) - 4)),
      top: anchor.top + 255 > host.clientHeight ? Math.max(4, anchor.top - 260) : anchor.top });
  }

  function accept(index: number) {
    const active = completion();
    const document = doc();
    if (!active || !document?.body) return;
    const option = active.result.options[index];
    const range = textRange(document, editableTextMap(document.body), active.result.from, active.to);
    if (!option || !range) return;
    range.deleteContents();
    const replacement = document.createTextNode(option.label);
    range.insertNode(replacement);
    range.setStartAfter(replacement);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    setCompletion(undefined);
    emit();
    document.body.focus();
  }

  function hoverLink(event: MouseEvent) {
    const document = doc();
    if (!document?.body || !(event.ctrlKey || event.metaKey)) {
      clearHoveredLink(); return;
    }
    const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    const fallback = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null })
      .caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = position?.offsetNode ?? fallback?.startContainer;
    const offset = position?.offset ?? fallback?.startOffset;
    if (!node || offset === undefined) { clearHoveredLink(); return; }
    const map = editableTextMap(document.body);
    const at = textOffset(map, node, offset);
    const link = at === undefined ? undefined : linksIn(map.source, props.functions, {}, props.dialect ?? "classic").find(item => at >= item.from && at <= item.to);
    if (!link) { clearHoveredLink(); return; }
    const range = textRange(document, map, link.from, link.to);
    if (!range) return;
    hoveredLink = link;
    document.body.style.cursor = "pointer";
    const rect = range.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    setLinkMark({ left: frameRect.left - hostRect.left + rect.left,
      top: frameRect.top - hostRect.top + rect.bottom - 2, width: rect.width, height: 2 });
  }

  function clearHoveredLink() {
    hoveredLink = undefined;
    setLinkMark(undefined);
    if (doc()?.body) doc()!.body.style.cursor = "";
  }

  function select() {
    const selection = doc()?.getSelection();
    if (!selection?.anchorNode) return;
    selectedNode = selection.anchorNode;
    const available = (["td", "tr", "li"] as Unit[]).filter(kind => unitAt(selectedNode, kind));
    setSelectedUnit(previous => previous && available.includes(previous) ? previous : available[0]);
  }

  function insertLoop() {
    const target = chosenUnit();
    if (!target) { setMessage(props.label("wysiwygSelectUnit")); return; }
    const scope = target.tagName === "TR" ? "Row" : target.tagName === "LI" ? "ListItem" : "Cell";
    const opening = `%(for-each input.items item promote: (${scope} scaffold: true))`;
    target.before(scaffold(target, opening));
    target.after(scaffold(target, "%(end)"));
    setMessage("");
    emit();
  }

  function scaffold(target: HTMLElement, value: string): HTMLElement {
    const document = target.ownerDocument;
    const unit = document.createElement(target.tagName.toLowerCase());
    if (unit.tagName === "TR") {
      const cell = document.createElement("td");
      cell.colSpan = Math.max(1, target.querySelectorAll(":scope > td, :scope > th").length);
      cell.textContent = value;
      unit.append(cell);
    } else unit.textContent = value;
    return unit;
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

  return <div ref={host} class="wysiwyg-editor">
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
      <button onPointerDown={event => event.preventDefault()} onClick={insertLoop} disabled={!selectedUnit()}>{props.label("wysiwygRepeat")}</button>
      <span class="wysiwyg-unit-chooser">
        {(["tr", "td", "li"] as Unit[]).map(unit => <button class={selectedUnit() === unit ? "active" : ""} disabled={!unitAt(selectedNode, unit)} onPointerDown={event => event.preventDefault()} onClick={() => setSelectedUnit(unit)}>{`<${unit}>`}</button>)}
      </span>
      <span>{selectedUnit() ? `<${selectedUnit()}>` : props.label("wysiwygSelectUnit")}</span>
    </div>
    <iframe ref={frame} title={props.label("wysiwygTitle")} sandbox="allow-same-origin" srcdoc={'<!doctype html><html><head><meta charset="utf-8"><style>html{font:15px/1.6 system-ui,sans-serif;background:#fff;color:#23303b}html[data-theme=dark]{background:#182431;color:#ecf0f3}body{min-height:100vh;margin:0;padding:20px;outline:none}table{border-collapse:collapse}td,th{border:1px solid #87939b;padding:6px 10px}li{padding:2px 4px}</style></head><body></body></html>'}
      onLoad={() => {
        const document = doc();
        if (!document) return;
        load(props.value);
        document.addEventListener("selectionchange", select);
        document.body.addEventListener("input", emit);
        document.body.addEventListener("input", () => { void updateCompletion(); });
        document.body.addEventListener("keyup", event => {
          if (event.key === "Control" || event.key === "Meta") clearHoveredLink();
          if (event.key === "Escape") setCompletion(undefined);
          else if (event.key !== "Tab" && event.key !== "Enter") void updateCompletion();
        });
        document.body.addEventListener("keydown", event => {
          if (completion() && (event.key === "Tab" || event.key === "Enter")) {
            event.preventDefault(); accept(0);
          }
        });
        document.body.addEventListener("mousemove", hoverLink);
        document.body.addEventListener("mouseleave", clearHoveredLink);
        document.body.addEventListener("click", event => {
          if (!(event.ctrlKey || event.metaKey) || !hoveredLink) return;
          event.preventDefault();
          if (hoveredLink.path) props.onJump?.(hoveredLink.path);
          else if (hoveredLink.signature) props.onFunctionJump?.(hoveredLink.signature, hoveredLink.functionName, hoveredLink.functionKind);
        });
        document.body.addEventListener("click", () => { select(); void updateCompletion(); });
        document.body.addEventListener("blur", emit, true);
      }}/>
    {linkMark() && <div class="wysiwyg-link-mark" style={`left:${linkMark()!.left}px;top:${linkMark()!.top}px;width:${linkMark()!.width}px;height:${linkMark()!.height}px`}/>}
    {completion() && <div class="wysiwyg-completion" style={`left:${completion()!.left}px;top:${completion()!.top}px`}>
      {completion()!.result.options.slice(0, 12).map((option, index) => <button onPointerDown={event => event.preventDefault()} onClick={() => accept(index)}>
        <span>{option.label}</span><small>{option.detail}</small>
      </button>)}
    </div>}
    {message() && <div class="wysiwyg-message">{message()}</div>}
  </div>;
}
