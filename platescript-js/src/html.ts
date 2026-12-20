/** Promote visible steering rows, cells and list items to their surrounding HTML structure. */
export function expandHtmlStructure(source: string): string {
  if (typeof document === "undefined" || !source.includes("%(")) return source;
  const template = document.createElement("template");
  template.innerHTML = source;
  const scope = (element: Element): "ListItem" | "Row" | "Cell" | undefined => {
    const tag = element.localName;
    return tag === "li" ? "ListItem" : tag === "tr" ? "Row" : tag === "td" || tag === "th" ? "Cell" : undefined;
  };
  const marker = (element: Element): string | undefined => {
    if (element.localName === "tr" && (element.children.length !== 1 || !["td", "th"].includes(element.children[0].localName))) return;
    const content = element.textContent?.trim() ?? "";
    return content.startsWith("%(") && content.endsWith(")") && content.indexOf("%(", 2) < 0
      ? content.slice(2, -1).trim() : undefined;
  };
  const walk = (parent: ParentNode): void => {
    for (const child of Array.from(parent.children)) {
      const instruction = scope(child) && marker(child);
      if (instruction && (/^forEach\s*\(/.test(instruction) || ["end", "else", "empty"].includes(instruction))) {
        child.replaceWith(document.createTextNode(`%(${instruction})`));
      } else walk(child);
    }
  };
  walk(template.content);
  return template.innerHTML;
}
