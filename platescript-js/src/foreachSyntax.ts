/** Read a template foreach header in linear time, including untrusted template input. */
export function parseForeachInstruction(source: string): { name: string; valueName?: string; collection: string } | undefined {
  let cursor = 0;
  const skipSpace = () => { while (cursor < source.length && /\s/.test(source[cursor])) cursor++; };
  const word = () => {
    const start = cursor;
    if (!/[A-Za-z_]/.test(source[cursor] ?? "")) return "";
    cursor++;
    while (cursor < source.length && /[A-Za-z0-9_]/.test(source[cursor])) cursor++;
    return source.slice(start, cursor);
  };
  if (word() !== "foreach") return;
  skipSpace();
  if (source[cursor++] !== "(") return;
  skipSpace();
  const qualifier = word();
  if (qualifier !== "const" && qualifier !== "let") return;
  if (!/\s/.test(source[cursor] ?? "")) return;
  skipSpace();
  const name = word();
  if (!name) return;
  skipSpace();
  let valueName: string | undefined;
  if (source[cursor] === ",") {
    if (qualifier !== "const") return;
    cursor++; skipSpace();
    if (word() !== qualifier || !/\s/.test(source[cursor] ?? "")) return;
    skipSpace(); valueName = word();
    if (!valueName || valueName === name) return;
    skipSpace();
  }
  if (word() !== "of" || !/\s/.test(source[cursor] ?? "")) return;
  skipSpace();
  if (source.at(-1) !== ")") return;
  const collection = withoutForeachPromote(source)?.slice(cursor, -1).trim();
  return collection ? { name, ...(valueName ? { valueName } : {}), collection } : undefined;
}

/** Strip the HTML/Word structure option while preserving every position before it. */
export function withoutForeachPromote(source: string): string | undefined {
  if (!source.trimEnd().endsWith(")")) return;
  let depth = 0, quote = "", escaped = false;
  for (let cursor = source.indexOf("(") + 1; cursor < source.length - 1; cursor++) {
    const char = source[cursor];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === "\"" || char === "'") { quote = char; continue; }
    if (char === "(" || char === "[" || char === "{") depth++;
    else if (")]}".includes(char)) depth--;
    else if (char === "," && depth === 0) {
      let start = cursor + 1;
      while (start < source.length - 1 && /\s/.test(source[start])) start++;
      if (!source.startsWith("promote", start) || /[\w]/.test(source[start + 7] ?? "")) continue;
      const option = source.slice(start, -1).trim();
      if (!/^promote\s*:\s*(?:Row|Cell|ListItem)\s*\{\s*(?:scaffold\s*:\s*(?:true|false)\s*)?\}$/.test(option)) return;
      return source.slice(0, cursor) + ")";
    }
  }
  return source;
}
