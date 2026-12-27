/** Promote visible steering rows, cells and list items to their surrounding HTML structure. */
export function expandHtmlStructure(source: string): string {
  if (typeof document === "undefined" || !source.includes("%(")) return source;
  const template = document.createElement("template");
  template.innerHTML = source;
  type Scope = "ListItem" | "Row" | "Cell";
  const scope = (element: Element): Scope | undefined => {
    const tag = element.localName;
    return tag === "li" ? "ListItem" : tag === "tr" ? "Row" : tag === "td" || tag === "th" ? "Cell" : undefined;
  };
  const marker = (element: Element): string | undefined => {
    if (element.localName === "tr" && (element.children.length !== 1 || !["td", "th"].includes(element.children[0].localName))) return;
    const content = element.textContent?.trim() ?? "";
    return content.startsWith("%(") && content.endsWith(")") && content.indexOf("%(", 2) < 0
      ? content.slice(2, -1).trim() : undefined;
  };
  let changed = false;
  const walk = (parent: ParentNode): void => {
    const open: Scope[] = [];
    for (const child of Array.from(parent.children)) {
      const host = scope(child);
      const instruction = host && marker(child);
      const expected = open.at(-1);
      if (host && instruction && /^(?:end|else|empty)$/.test(instruction)) {
        if (host === expected) {
          child.replaceWith(document.createTextNode(`%(${instruction})`)); changed = true;
          if (instruction === "end") open.pop();
          continue;
        }
        if (host !== "Row" || expected !== "Cell" && expected !== undefined)
          throw new Error(`Ambiguous or unmatched HTML structural closing in <${child.localName}>`);
      } else if (host && instruction?.startsWith("foreach (")) {
        const promotion = /promote\s*:\s*(ListItem|Row|Cell)\s*\{\s*(?:scaffold\s*:\s*(true|false)\s*)?\}/.exec(instruction);
        const requested = promotion?.[1] as Scope | undefined ?? host;
        if (requested !== host) {
          if (host !== "Row" || requested !== "Cell")
            throw new Error(`HTML promotion ${requested} does not match <${child.localName}>`);
        } else {
          if (promotion?.[2] === "false")
            throw new Error("A marker-only HTML steering element requires scaffold: true");
          child.replaceWith(document.createTextNode(`%(${instruction})`)); changed = true;
          open.push(host);
          continue;
        }
      }
      walk(child);
    }
    if (open.length) throw new Error(`Unclosed HTML structural loop in <${parent instanceof Element ? parent.localName : "fragment"}>`);
  };
  walk(template.content);
  return changed ? template.innerHTML : source;
}
