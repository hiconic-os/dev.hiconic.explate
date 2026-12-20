import { Show, createEffect, createSignal, onCleanup } from "solid-js";
import { templateRanges } from "./templateSyntax";
import { completionAt, linksIn, type TemplateCompletion, type TemplateLink } from "./templateNavigation";
import { editableTextMap, textOffset, textRange } from "./editableTextMap";
import { hoverLines } from "./editorHover";
import { Table2 } from "lucide-solid";
import type { ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import { EditorParserClient, type ParsedRange } from "./editorParserClient";
import { syntaxIndex, type SyntaxRole } from "@dev.hiconic/platescript";

type Unit = "tr" | "td" | "li";

const blockTags = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "CAPTION", "DD", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL"]);
const imagePlaceholder = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="100%" height="100%" fill="#dbe8ed"/><text x="60" y="44" text-anchor="middle" fill="#365464" font-family="sans-serif" font-size="13">Image</text></svg>');

export function WysiwygEditor(props: {
  value: string; onChange: (value: string) => void; theme: "dark" | "light";
  diagnostics?: { from: number; to: number; message: string }[];
  dialect?: "classic" | "modern";
  rootType?: string; modelTypes: ExplateType[]; functions: ExplateFunction[];
  resolveType?: (signature: string) => Promise<ExplateType>;
  onJump?: (path: string) => void; onFunctionJump?: (signature: string, name?: string, kind?: string) => void;
  onTypeJump?: (signature: string) => void;
  label: (key: string) => string;
}) {
  let host!: HTMLDivElement;
  let frame!: HTMLIFrameElement;
  let currentSource = "";
  let selectedNode: Node | null = null;
  let completionRequest = 0;
  const completionParser = new EditorParserClient();
  const linkParser = new EditorParserClient();
  let linkCache: { source: string; parsed: ParsedRange[]; links: TemplateLink[] } | undefined;
  let pendingLinkSource = "";
  onCleanup(() => { completionParser.dispose(); linkParser.dispose(); });
  let hoveredLink: TemplateLink | undefined;
  let imageTarget: HTMLImageElement | undefined;
  let imageRange: Range | undefined;
  let tableRange: Range | undefined;
  let loopTarget: HTMLElement | null = null;
  const [selectedUnit, setSelectedUnit] = createSignal<Unit>();
  const [message, setMessage] = createSignal("");
  const [completion, setCompletion] = createSignal<{ result: TemplateCompletion; to: number; left: number; top: number }>();
  const [completionIndex, setCompletionIndex] = createSignal(0);
  const [linkMark, setLinkMark] = createSignal<{ left: number; top: number; width: number; height: number }>();
  const [symbolHover, setSymbolHover] = createSignal<{ left: number; top: number; lines: string[] }>();
  const [imageEditing, setImageEditing] = createSignal(false);
  const [imageExpression, setImageExpression] = createSignal("");
  const [imageAlt, setImageAlt] = createSignal("");
  const [tableEditing, setTableEditing] = createSignal(false);
  const [tableRows, setTableRows] = createSignal(3);
  const [tableColumns, setTableColumns] = createSignal(2);
  const [tableHeader, setTableHeader] = createSignal(true);
  const [loopEditing, setLoopEditing] = createSignal(false);
  const [loopCollection, setLoopCollection] = createSignal("");
  const [loopItem, setLoopItem] = createSignal("item");
  const [inTable, setInTable] = createSignal(false);
  const [activeCell, setActiveCell] = createSignal<HTMLTableCellElement | null>(null);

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
    clone.querySelectorAll<HTMLImageElement>("img[data-editor-template-src]").forEach(image => {
      image.setAttribute("src", image.dataset.editorTemplateSrc ?? "");
      image.removeAttribute("data-editor-template-src");
    });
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
    updateSyntaxColors();
  }

  // CSS highlights paint the editable text without inserting spans into the template DOM.
  function updateSyntaxColors() {
    const document = doc();
    const window = document?.defaultView as (Window & {
      CSS?: { highlights?: { set: (name: string, value: Highlight) => void } };
      Highlight?: new (...ranges: Range[]) => Highlight;
    }) | null;
    const registry = window?.CSS?.highlights;
    if (!document?.body || !registry || !window.Highlight) return;
    const HighlightCtor = window.Highlight;
    if (!document.getElementById("explate-syntax-colors")) {
      const style = document.createElement("style");
      style.id = "explate-syntax-colors";
      style.textContent = `
        ::highlight(explate-keyword),::highlight(explate-boolean),::highlight(explate-null),::highlight(explate-operator){color:#7754ae}
        ::highlight(explate-declaration),::highlight(explate-variable),::highlight(explate-property){color:#087d91}
        ::highlight(explate-function),::highlight(explate-member){color:#a05d18}
        ::highlight(explate-instruction-name){color:#a05d18}
        ::highlight(explate-type){color:#17668d}
        ::highlight(explate-enum),::highlight(explate-argument),::highlight(explate-number){color:#9a5c1f}
        ::highlight(explate-string){color:#357333}
        html[data-theme=dark] ::highlight(explate-keyword),html[data-theme=dark] ::highlight(explate-boolean),html[data-theme=dark] ::highlight(explate-null),html[data-theme=dark] ::highlight(explate-operator){color:#d2a7e6}
        html[data-theme=dark] ::highlight(explate-declaration),html[data-theme=dark] ::highlight(explate-variable),html[data-theme=dark] ::highlight(explate-property){color:#9de2cf}
        html[data-theme=dark] ::highlight(explate-function),html[data-theme=dark] ::highlight(explate-member){color:#e6c382}
        html[data-theme=dark] ::highlight(explate-instruction-name){color:#e6c382}
        html[data-theme=dark] ::highlight(explate-type){color:#91c7eb}
        html[data-theme=dark] ::highlight(explate-enum),html[data-theme=dark] ::highlight(explate-argument),html[data-theme=dark] ::highlight(explate-number){color:#e6bf87}
        html[data-theme=dark] ::highlight(explate-string){color:#a7d6a4}`;
      document.head.append(style);
    }
    const map = editableTextMap(document.body);
    const output: Range[] = [];
    const instruction: Range[] = [];
    const delimiters: Range[] = [];
    for (const marker of templateRanges(map.source)) {
      const end = marker.to < map.source.length ? marker.to + 1 : marker.to;
      const body = textRange(document, map, marker.from, marker.to);
      const open = textRange(document, map, marker.from - 2, marker.from);
      const close = end > marker.to ? textRange(document, map, marker.to, end) : undefined;
      if (body && !body.collapsed) (marker.kind === "output" ? output : instruction).push(body);
      if (open) delimiters.push(open);
      if (close) delimiters.push(close);
    }
    registry.set("explate-output", new HighlightCtor(...output));
    registry.set("explate-instruction", new HighlightCtor(...instruction));
    registry.set("explate-delimiter", new HighlightCtor(...delimiters));
    pendingLinkSource = map.source;
    linkParser.cancel();
    void linkParser.links(map.source).then(parsed => {
      if (!document.body || editableTextMap(document.body).source !== map.source) return;
      linkCache = { source: map.source, parsed,
        links: linksIn(map.source, props.functions, {}, props.dialect ?? "classic", props.modelTypes, props.rootType, parsed) };
      const byRole = new Map<SyntaxRole, Range[]>();
      for (const expression of parsed) for (const span of syntaxIndex(expression.expression)) {
        if (span.range.from < expression.from || span.range.to > expression.to) continue;
        const range = textRange(document, map, span.range.from, span.range.to);
        const role = expression.instructionName?.from === span.range.from && expression.instructionName?.to === span.range.to
          ? "instruction" : span.role;
        if (range && !range.collapsed) byRole.set(role, [...(byRole.get(role) ?? []), range]);
      }
      for (const role of ["keyword", "instruction", "declaration", "variable", "property", "function", "member", "operator", "type", "enum", "string", "number", "boolean", "null", "argument"] as SyntaxRole[])
        registry.set(role === "instruction" ? "explate-instruction-name" : `explate-${role}`, new HighlightCtor(...(byRole.get(role) ?? [])));
    });
  }

  function load(value: string) {
    const document = doc();
    if (!document?.body) return;
    document.documentElement.dataset.theme = props.theme;
    const staged = document.createElement("template");
    staged.innerHTML = value;
    staged.content.querySelectorAll<HTMLImageElement>("img[src]").forEach(image => {
      const source = image.getAttribute("src") ?? "";
      if (source.includes("${")) {
        image.dataset.editorTemplateSrc = source;
        image.setAttribute("src", imagePlaceholder);
      }
    });
    document.body.replaceChildren(staged.content);
    document.body.contentEditable = "true";
    document.body.spellcheck = false;
    currentSource = value;
    completionRequest++;
    setCompletion(undefined);
    setLinkMark(undefined);
    selectedNode = null;
    setActiveCell(null);
    setInTable(false);
    updateSyntaxColors();
  }

  function point(range: Range) {
    const rect = range.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    return { left: frameRect.left - hostRect.left + rect.left, top: frameRect.top - hostRect.top + rect.bottom };
  }

  async function updateCompletion() {
    const request = ++completionRequest;
    const document = doc();
    const selection = document?.getSelection();
    if (!document?.body || !selection?.rangeCount || !selection.isCollapsed || !selection.anchorNode) {
      setCompletion(undefined); return;
    }
    const map = editableTextMap(document.body);
    const to = textOffset(map, selection.anchorNode, selection.anchorOffset);
    if (to === undefined) { setCompletion(undefined); return; }
    let parsed;
    if ((props.dialect ?? "classic") === "modern") {
      const active = templateRanges(map.source.slice(0, to)).at(-1);
      if (active && active.to === to && active.opening !== "%(") {
        completionParser.cancel();
        parsed = await completionParser.completion(map.source.slice(active.from, to), active.from);
        if (request !== completionRequest) return;
      }
    }
    const result = await completionAt(map.source, to, props.rootType, props.modelTypes, props.functions, props.resolveType, {}, props.dialect ?? "classic", parsed);
    if (request !== completionRequest) return;
    if (!result) { setCompletion(undefined); return; }
    const prefix = map.source.slice(result.from, to).toLowerCase();
    result.options = result.options.filter(option => option.label.toLowerCase().startsWith(prefix));
    if (!result.options.length) { setCompletion(undefined); return; }
    const caret = selection.getRangeAt(0).cloneRange();
    const anchor = point(caret);
    setCompletionIndex(0);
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

  function dismissCompletion() {
    completionRequest++;
    setCompletion(undefined);
  }

  function moveCompletion(direction: number) {
    const count = completion()?.result.options.length ?? 0;
    if (!count) return;
    setCompletionIndex(index => (index + direction + count) % count);
    requestAnimationFrame(() => host.querySelector(".wysiwyg-completion button.active")?.scrollIntoView({ block: "nearest" }));
  }

  function hoverLink(event: MouseEvent) {
    const document = doc();
    if (!document?.body) {
      clearHoveredLink(); return;
    }
    const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    const fallback = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null })
      .caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = position?.offsetNode ?? fallback?.startContainer;
    const offset = position?.offset ?? fallback?.startOffset;
    if (!node || offset === undefined) { clearHoveredLink(); return; }
    const map = editableTextMap(document.body);
    if ((props.dialect ?? "classic") === "modern" && linkCache?.source !== map.source) {
      clearHoveredLink();
      if (pendingLinkSource !== map.source) {
        pendingLinkSource = map.source;
        linkParser.cancel();
        void linkParser.links(map.source).then(parsed => {
          if (pendingLinkSource !== map.source) return;
          linkCache = { source: map.source, parsed,
            links: linksIn(map.source, props.functions, {}, props.dialect ?? "classic", props.modelTypes, props.rootType, parsed) };
          hoverLink(event);
        });
      }
      return;
    }
    const at = textOffset(map, node, offset);
    const link = at === undefined ? undefined : linkCache?.links.find(item => at >= item.from && at <= item.to);
    if (!link) { clearHoveredLink(); return; }
    const range = textRange(document, map, link.from, link.to);
    if (!range) return;
    hoveredLink = link;
    document.body.style.cursor = event.ctrlKey || event.metaKey ? "pointer" : "";
    const rect = range.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    const left = frameRect.left - hostRect.left + rect.left;
    const top = frameRect.top - hostRect.top + rect.bottom;
    const lines = hoverLines(link, map.source.slice(link.from, link.to), props.rootType, props.modelTypes, props.functions);
    setSymbolHover(previous => previous?.left === left && previous.top === top + 5 && previous.lines.join("\n") === lines.join("\n")
      ? previous : lines.length ? { left, top: top + 5, lines } : undefined);
    setLinkMark(event.ctrlKey || event.metaKey ? { left, top: top - 1, width: rect.width, height: 1 } : undefined);
  }

  function clearHoveredLink() {
    hoveredLink = undefined;
    setLinkMark(undefined);
    setSymbolHover(undefined);
    if (doc()?.body) doc()!.body.style.cursor = "";
  }

  function select() {
    const selection = doc()?.getSelection();
    if (!selection?.anchorNode) return;
    selectedNode = selection.anchorNode;
    const available = (["td", "tr", "li"] as Unit[]).filter(kind => unitAt(selectedNode, kind));
    setSelectedUnit(previous => previous && available.includes(previous) ? previous : available[0]);
    const cell = selectedCell();
    setActiveCell(cell);
    setInTable(!!cell);
  }

  function insertLoop() {
    const target = chosenUnit();
    if (!target) { setMessage(props.label("wysiwygSelectUnit")); return; }
    loopTarget = target;
    const root = props.modelTypes.find(item => item.signature === props.rootType);
    const collection = (Array.from(root?.properties ?? []) as ExplateProperty[])
      .find(property => /^(list|set)</.test(property.typeSignature));
    setLoopCollection(collection ? `input.${collection.name}` : "input.items");
    setLoopItem("item");
    setLoopEditing(true);
  }

  function applyLoop() {
    const target = loopTarget;
    if (!target) { setLoopEditing(false); return; }
    const collection = loopCollection().trim();
    const item = loopItem().trim();
    if (!/^input(?:\.[A-Za-z_$][\w$]*)+$/.test(collection) || !/^[A-Za-z_$][\w$]*$/.test(item)) {
      setMessage(props.label("wysiwygInvalidLoop")); return;
    }
    const opening = `%(foreach (const ${item} of ${collection}))`;
    target.before(scaffold(target, opening));
    target.after(scaffold(target, "%(end)"));
    loopTarget = null; setLoopEditing(false); setMessage("");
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
    tableRange = selection?.rangeCount && document?.body.contains(selection.getRangeAt(0).startContainer)
      ? selection.getRangeAt(0).cloneRange() : undefined;
    setTableRows(3); setTableColumns(2); setTableHeader(true); setTableEditing(true);
  }

  function applyTable() {
    const document = doc();
    if (!document) return;
    const rows = Math.max(1, Math.min(20, tableRows()));
    const columns = Math.max(1, Math.min(12, tableColumns()));
    const table = document.createElement("table");
    const body = document.createElement("tbody");
    if (tableHeader()) {
      const head = document.createElement("thead");
      const headerRow = document.createElement("tr");
      for (let column = 0; column < columns; column++) {
        const cell = document.createElement("th");
        cell.textContent = `${props.label("wysiwygColumn")} ${column + 1}`;
        headerRow.append(cell);
      }
      head.append(headerRow); table.append(head);
    }
    table.append(body);
    for (let row = 0; row < rows; row++) {
      const tr = document.createElement("tr");
      for (let column = 0; column < columns; column++) {
        const cell = document.createElement("td");
        cell.append(document.createElement("br"));
        tr.append(cell);
      }
      body.append(tr);
    }
    const range = tableRange;
    if (range && document.body.contains(range.startContainer)) {
      const element = range.startContainer.nodeType === 1 ? range.startContainer as Element : range.startContainer.parentElement;
      const paragraph = element?.closest("p,h1,h2,h3,h4,h5,h6");
      if (paragraph && document.body.contains(paragraph)) paragraph.after(table);
      else { range.deleteContents(); range.insertNode(table); }
    } else document.body.append(table);
    const first = body.querySelector("td");
    if (first) {
      const caret = document.createRange();
      caret.selectNodeContents(first);
      caret.collapse(true);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(caret);
    }
    tableRange = undefined; setTableEditing(false); select(); emit();
  }

  function selectedCell(): HTMLTableCellElement | null {
    const element = selectedNode?.nodeType === 1 ? selectedNode as Element : selectedNode?.parentElement;
    return element?.closest("td, th") as HTMLTableCellElement | null;
  }

  function focusTableCell(cell: HTMLTableCellElement | null) {
    if (!cell?.isConnected) {
      selectedNode = null; setActiveCell(null); setInTable(false); setSelectedUnit(undefined);
      return;
    }
    const document = doc()!;
    const caret = document.createRange();
    caret.selectNodeContents(cell); caret.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges(); selection?.addRange(caret);
    selectedNode = cell;
    setActiveCell(cell);
    setInTable(true);
    setSelectedUnit(cell.tagName === "TH" ? "tr" : "td");
  }

  function mergeCellRight() {
    const cell = activeCell();
    const right = cell?.nextElementSibling as HTMLTableCellElement | null;
    if (!cell || !right || !/^(TD|TH)$/.test(right.tagName) || cell.rowSpan !== 1 || right.rowSpan !== 1) return;
    const leftHasContent = !!cell.textContent?.trim() || !!cell.querySelector("img,svg,table");
    const rightHasContent = !!right.textContent?.trim() || !!right.querySelector("img,svg,table");
    if (rightHasContent) {
      if (!leftHasContent) cell.replaceChildren();
      else { cell.querySelector(":scope > br:only-child")?.remove(); cell.append(doc()!.createElement("br")); }
      cell.append(...Array.from(right.childNodes));
    }
    cell.colSpan += right.colSpan;
    right.remove();
    focusTableCell(cell);
    setMessage("");
    emit();
  }

  function splitCell() {
    const cell = activeCell();
    if (!cell || cell.colSpan < 2 || cell.rowSpan !== 1) return;
    const sibling = doc()!.createElement(cell.tagName.toLowerCase()) as HTMLTableCellElement;
    sibling.append(doc()!.createElement("br"));
    cell.colSpan--;
    cell.after(sibling);
    focusTableCell(sibling);
    setMessage("");
    emit();
  }

  function changeTable(change: "row" | "column" | "deleteRow" | "deleteColumn") {
    const cell = selectedCell();
    const row = cell?.parentElement as HTMLTableRowElement | null;
    const table = row?.closest("table");
    if (!cell || !row || !table) return;
    const scaffoldRow = (candidate: HTMLTableRowElement) => candidate.cells.length === 1
      && candidate.cells[0].colSpan > 1 && candidate.cells[0].rowSpan === 1;
    if ((change === "column" || change === "deleteColumn") && Array.from(table.rows).some(sibling =>
      !scaffoldRow(sibling) && Array.from(sibling.cells).some(part => part.colSpan !== 1 || part.rowSpan !== 1))) {
      setMessage(props.label("wysiwygMergedCells")); return;
    }
    const index = cell.cellIndex;
    let focusCell: HTMLTableCellElement | null = cell;
    if (change === "row") {
      const next = row.cloneNode(false) as HTMLTableRowElement;
      for (const original of Array.from(row.cells)) {
        const fresh = original.cloneNode(false) as HTMLTableCellElement;
        fresh.append(doc()!.createElement("br"));
        next.append(fresh);
      }
      row.after(next);
      focusCell = next.cells[Math.min(index, next.cells.length - 1)];
    } else if (change === "deleteRow") {
      if (row.textContent?.includes("%(") && scaffoldRow(row)) {
        setMessage(props.label("wysiwygControlRow")); return;
      }
      if (table.rows.length > 1) {
        focusCell = (row.nextElementSibling as HTMLTableRowElement | null)?.cells[index]
          ?? (row.previousElementSibling as HTMLTableRowElement | null)?.cells[index] ?? null;
        row.remove();
      }
    } else if (change === "column") {
      for (const sibling of Array.from(table.rows)) {
        if (scaffoldRow(sibling)) { sibling.cells[0].colSpan++; continue; }
        const original = sibling.cells[Math.min(index, sibling.cells.length - 1)];
        if (!original) continue;
        const fresh = original.cloneNode(false) as HTMLTableCellElement;
        fresh.colSpan = 1;
        fresh.append(doc()!.createElement("br"));
        original.after(fresh);
        if (sibling === row) focusCell = fresh;
      }
    } else if (Array.from(table.rows).some(sibling => !scaffoldRow(sibling) && sibling.cells.length > 1)) {
      for (const sibling of Array.from(table.rows)) {
        if (scaffoldRow(sibling)) sibling.cells[0].colSpan--;
        else sibling.cells[index]?.remove();
      }
      focusCell = row.cells[Math.min(index, row.cells.length - 1)] ?? null;
    }
    focusTableCell(focusCell);
    emit();
  }

  function editImage() {
    const document = doc();
    const selection = document?.getSelection();
    imageTarget = selectedNode?.nodeType === 1 && (selectedNode as Element).tagName === "IMG"
      ? selectedNode as HTMLImageElement : undefined;
    imageRange = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined;
    const root = props.modelTypes.find(item => item.signature === props.rootType);
    const resource = (Array.from(root?.properties ?? []) as ExplateProperty[])
      .find(property => property.typeSignature.endsWith(".Resource"));
    setImageExpression(imageTarget?.dataset.editorTemplateSrc ?? (resource ? `\${input.${resource.name}.dataUrl()}` : "${input.logo.dataUrl()}"));
    setImageAlt(imageTarget?.alt ?? "");
    setImageEditing(true);
  }

  function applyImage() {
    const document = doc();
    if (!document) return;
    const expression = imageExpression().trim();
    if (!/^\$\{.+\}$/.test(expression)) { setMessage(props.label("wysiwygImageExpressionError")); return; }
    const image = imageTarget ?? document.createElement("img");
    image.dataset.editorTemplateSrc = expression;
    image.setAttribute("src", imagePlaceholder);
    image.alt = imageAlt();
    if (!imageTarget) {
      if (imageRange && document.body.contains(imageRange.startContainer)) {
        imageRange.deleteContents(); imageRange.insertNode(image);
      } else document.body.append(image);
    }
    imageTarget = undefined; imageRange = undefined; setImageEditing(false); setMessage(""); emit();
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
      <button class="wysiwyg-table-button" title={props.label("wysiwygTable")} onPointerDown={event => event.preventDefault()} onClick={insertTable}><Table2 size={15}/>{props.label("wysiwygTable")}</button>
      <button title={props.label("wysiwygImage")} onPointerDown={event => event.preventDefault()} onClick={editImage}>▧</button>
      <span class="wysiwyg-toolbar-separator"/>
      <button onPointerDown={event => event.preventDefault()} onClick={insertExpression}>{props.label("wysiwygExpression")}</button>
      <button onPointerDown={event => event.preventDefault()} onClick={insertLoop} disabled={!selectedUnit()}>{props.label("wysiwygRepeat")}</button>
      <span class="wysiwyg-unit-chooser">
        {(["tr", "td", "li"] as Unit[]).map(unit => <button class={selectedUnit() === unit ? "active" : ""} disabled={!unitAt(selectedNode, unit)} onPointerDown={event => event.preventDefault()} onClick={() => setSelectedUnit(unit)}>{`<${unit}>`}</button>)}
      </span>
      <span>{selectedUnit() ? `<${selectedUnit()}>` : props.label("wysiwygSelectUnit")}</span>
    </div>
    <Show when={inTable()}><div class="wysiwyg-table-tools">
      <span>{props.label("wysiwygEditTable")}</span>
      <button onPointerDown={event => event.preventDefault()} onClick={() => changeTable("row")}>{props.label("wysiwygAddRow")}</button>
      <button onPointerDown={event => event.preventDefault()} onClick={() => changeTable("column")}>{props.label("wysiwygAddColumn")}</button>
      <button disabled={!activeCell()?.nextElementSibling || activeCell()?.rowSpan !== 1 || (activeCell()?.nextElementSibling as HTMLTableCellElement | null)?.rowSpan !== 1} onPointerDown={event => event.preventDefault()} onClick={mergeCellRight}>{props.label("wysiwygMergeRight")}</button>
      <button disabled={!activeCell() || activeCell()!.colSpan < 2 || activeCell()!.rowSpan !== 1} onPointerDown={event => event.preventDefault()} onClick={splitCell}>{props.label("wysiwygSplitCell")}</button>
      <button onPointerDown={event => event.preventDefault()} onClick={() => changeTable("deleteRow")}>{props.label("wysiwygDeleteRow")}</button>
      <button onPointerDown={event => event.preventDefault()} onClick={() => changeTable("deleteColumn")}>{props.label("wysiwygDeleteColumn")}</button>
    </div></Show>
    <Show when={imageEditing()}><div class="wysiwyg-image-editor">
      <label>{props.label("wysiwygImageSource")}<input value={imageExpression()} onInput={event => setImageExpression(event.currentTarget.value)}/></label>
      <label>{props.label("wysiwygImageAlt")}<input value={imageAlt()} onInput={event => setImageAlt(event.currentTarget.value)}/></label>
      <button class="primary" onClick={applyImage}>{props.label("wysiwygApply")}</button>
      <button onClick={() => setImageEditing(false)}>{props.label("wysiwygCancel")}</button>
    </div></Show>
    <Show when={tableEditing()}><div class="wysiwyg-image-editor wysiwyg-table-editor">
      <label>{props.label("wysiwygRows")}<input type="number" min="1" max="20" value={tableRows()} onInput={event => setTableRows(Number(event.currentTarget.value))}/></label>
      <label>{props.label("wysiwygColumns")}<input type="number" min="1" max="12" value={tableColumns()} onInput={event => setTableColumns(Number(event.currentTarget.value))}/></label>
      <label class="wysiwyg-table-header"><input type="checkbox" checked={tableHeader()} onChange={event => setTableHeader(event.currentTarget.checked)}/>{props.label("wysiwygHeaderRow")}</label>
      <button class="primary" onClick={applyTable}>{props.label("wysiwygApply")}</button>
      <button onClick={() => { tableRange = undefined; setTableEditing(false); }}>{props.label("wysiwygCancel")}</button>
    </div></Show>
    <Show when={loopEditing()}><div class="wysiwyg-image-editor">
      <label>{props.label("wysiwygLoopCollection")}<input value={loopCollection()} onInput={event => setLoopCollection(event.currentTarget.value)}/></label>
      <label>{props.label("wysiwygLoopItem")}<input value={loopItem()} onInput={event => setLoopItem(event.currentTarget.value)}/></label>
      <button class="primary" onClick={applyLoop}>{props.label("wysiwygApply")}</button>
      <button onClick={() => { loopTarget = null; setLoopEditing(false); }}>{props.label("wysiwygCancel")}</button>
    </div></Show>
    <iframe ref={frame} title={props.label("wysiwygTitle")} sandbox="allow-same-origin" srcdoc={'<!doctype html><html><head><meta charset="utf-8"><style>html{font:15px/1.6 system-ui,sans-serif;background:#fff;color:#23303b}html[data-theme=dark]{background:#182431;color:#ecf0f3}body{min-height:100vh;margin:0;padding:20px;outline:none}table{border-collapse:collapse}td,th{border:1px solid #87939b;padding:6px 10px}li{padding:2px 4px}::highlight(explate-output){color:#087d91}::highlight(explate-instruction){color:#7754ae}::highlight(explate-delimiter){color:#b14a62}html[data-theme=dark] ::highlight(explate-output){color:#73d4dc}html[data-theme=dark] ::highlight(explate-instruction){color:#d4adff}html[data-theme=dark] ::highlight(explate-delimiter){color:#ff9daf}</style></head><body></body></html>'}
      onLoad={() => {
        const document = doc();
        if (!document) return;
        load(props.value);
        document.addEventListener("selectionchange", select);
        document.body.addEventListener("input", emit);
        document.body.addEventListener("input", () => {
          if (completion()) void updateCompletion();
          else completionRequest++;
        });
        document.body.addEventListener("keyup", event => {
          if (event.key === "Control" || event.key === "Meta") clearHoveredLink();
        });
        document.body.addEventListener("keydown", event => {
          if ((event.ctrlKey || event.metaKey) && event.code === "Space") {
            event.preventDefault(); void updateCompletion(); return;
          }
          if (!completion()) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault(); moveCompletion(event.key === "ArrowDown" ? 1 : -1);
          } else if (event.key === "Tab" || event.key === "Enter") {
            event.preventDefault(); accept(completionIndex());
          } else if (event.key === "Escape") {
            event.preventDefault(); dismissCompletion();
          }
        });
        document.body.addEventListener("mousemove", hoverLink);
        document.body.addEventListener("mouseleave", clearHoveredLink);
        document.body.addEventListener("click", event => {
          if (!(event.ctrlKey || event.metaKey) || !hoveredLink) return;
          event.preventDefault();
          if (hoveredLink.declarationFrom !== undefined) {
            const map = editableTextMap(document.body);
            const range = textRange(document, map, hoveredLink.declarationFrom,
              hoveredLink.declarationFrom + 1);
            if (range) {
              const selection = document.getSelection();
              selection?.removeAllRanges(); selection?.addRange(range);
              document.body.focus();
            }
          } else if (hoveredLink.path) props.onJump?.(hoveredLink.path);
          else if (hoveredLink.typeSignature) props.onTypeJump?.(hoveredLink.typeSignature);
          else if (hoveredLink.signature) props.onFunctionJump?.(hoveredLink.signature, hoveredLink.functionName, hoveredLink.functionKind);
          else if (hoveredLink.memberReceiverPath && props.resolveType) {
            const link = hoveredLink;
            void (async () => {
              let type = props.rootType ? await props.resolveType!(props.rootType) : undefined;
              for (const part of link.memberReceiverPath!.split(".").slice(1)) {
                const property = (Array.from(type?.properties ?? []) as ExplateProperty[]).find(item => item.name === part);
                type = property ? await props.resolveType!(property.typeSignature) : undefined;
              }
              const member = (Array.from(type?.memberFunctions ?? []) as ExplateFunction[]).find(item =>
                item.name === link.functionName || item.operatorSymbol === link.functionName);
              if (member) props.onFunctionJump?.(member.typeSignature, member.name, "member");
            })();
          }
        });
        document.body.addEventListener("click", event => {
          const target = event.target as Element;
          if (target.tagName === "IMG") selectedNode = target;
          else if (target.closest("td,th")) {
            selectedNode = target;
            setActiveCell(selectedCell());
            setInTable(true);
            setSelectedUnit(previous => previous === "tr" ? previous : "td");
          } else select();
          dismissCompletion();
        });
        document.body.addEventListener("blur", emit, true);
      }}/>
    {linkMark() && <div class="wysiwyg-link-mark" style={`left:${linkMark()!.left}px;top:${linkMark()!.top}px;width:${linkMark()!.width}px;height:${linkMark()!.height}px`}/>}
    {symbolHover() && <div class="wysiwyg-symbol-tooltip plate-symbol-tooltip" style={`left:${symbolHover()!.left}px;top:${symbolHover()!.top}px`}>
      <strong>{symbolHover()!.lines[0]}</strong>{symbolHover()!.lines.slice(1).map(line => <div>{line}</div>)}
    </div>}
    {completion() && <div class="wysiwyg-completion" role="listbox" style={`left:${completion()!.left}px;top:${completion()!.top}px`}>
      {completion()!.result.options.map((option, index) => <button role="option" aria-selected={completionIndex() === index} class={completionIndex() === index ? "active" : ""} onMouseEnter={() => setCompletionIndex(index)} onPointerDown={event => event.preventDefault()} onClick={() => accept(index)}>
        <span>{option.label}</span><small>{option.type === "member" ? `${props.label("memberFunctions")} · ${option.detail ?? ""}` : option.detail}</small>
      </button>)}
      <div class="wysiwyg-completion-help">{props.label("wysiwygCompletionKeys")}</div>
    </div>}
    {message() && <div class="wysiwyg-message">{message()}</div>}
    {props.diagnostics?.length ? <div class="wysiwyg-message" role="status">{props.diagnostics[0].message}</div> : null}
  </div>;
}
