export type TextPart = { node: Text; from: number; to: number };
export type EditableTextMap = { source: string; parts: TextPart[] };

const blockTags = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "CAPTION", "DD", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL"]);

/** A read-only view over the text seen by the user. Formatting nodes do not split expressions. */
export function editableTextMap(root: HTMLElement): EditableTextMap {
  const parts: TextPart[] = [];
  let source = "";
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text;
      parts.push({ node: text, from: source.length, to: source.length + text.data.length });
      source += text.data;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as Element;
      if (element.matches("script,style")) return;
      for (const child of element.childNodes) walk(child);
      if (blockTags.has(element.tagName)) source += "\n";
    }
  };
  for (const child of root.childNodes) walk(child);
  return { source, parts };
}

export function textOffset(map: EditableTextMap, node: Node, offset: number): number | undefined {
  const part = map.parts.find(item => item.node === node);
  return part ? part.from + Math.min(offset, part.to - part.from) : undefined;
}

export function textRange(document: Document, map: EditableTextMap, from: number, to: number): Range | undefined {
  const start = map.parts.find(item => from >= item.from && from < item.to)
    ?? map.parts.find(item => from === item.to);
  const end = from === to ? start : map.parts.find(item => to > item.from && to <= item.to)
    ?? map.parts.find(item => to === item.from);
  if (!start || !end) return;
  const range = document.createRange();
  range.setStart(start.node, from - start.from);
  range.setEnd(end.node, to - end.from);
  return range;
}
