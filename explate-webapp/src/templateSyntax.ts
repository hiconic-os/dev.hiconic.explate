export type TemplateRange = { from: number; to: number; kind: "output" | "instruction"; opening: "${" | "%(" | "%{" };
export type FunctionReference = { from: number; to: number; signature: string; functionName: string; functionKind: string };
export type KnownFunction = { name: string; kind: string; typeSignature: string; aliases?: Iterable<string> | null };

export const modernName = (name: string): string =>
  name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()).replace(/^([A-Z])/, letter => letter.toLowerCase());

function isEscaped(source: string, index: number): boolean {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor--) backslashes++;
  return backslashes % 2 !== 0;
}

// Match StringTemplateSource's marker boundaries for editor navigation, including
// incomplete expressions while typing. The selected evaluator validates complete code.
function markerEnd(source: string, from: number, closing: ")" | "}"): number {
  let quote = "";
  let braces = 0, brackets = 0, parentheses = 0;
  for (let cursor = from; cursor < source.length; cursor++) {
    const char = source[cursor];
    if (quote) {
      if (char === quote && !isEscaped(source, cursor)) quote = "";
    } else if (isEscaped(source, cursor)) {
      continue;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === "{") braces++;
    else if (char === "}") {
      if (closing === "}" && !braces && !brackets && !parentheses) return cursor;
      if (braces) braces--;
    } else if (char === "[") brackets++;
    else if (char === "]") brackets = Math.max(0, brackets - 1);
    else if (char === "(") parentheses++;
    else if (char === ")") {
      if (closing === ")" && !braces && !brackets && !parentheses) return cursor;
      parentheses = Math.max(0, parentheses - 1);
    }
  }
  return -1;
}

export function templateRanges(source: string): TemplateRange[] {
  const result: TemplateRange[] = [];
  for (let index = 0; index < source.length - 1; index++) {
    const opening = source.slice(index, index + 2);
    if (opening !== "${" && opening !== "%(" && opening !== "%{" && opening !== "#{") continue;
    if (isEscaped(source, index)) continue;
    const kind = opening === "${" ? "output" : "instruction";
    const from = index + 2;
    const end = markerEnd(source, from, opening === "%(" ? ")" : "}");
    if (opening !== "#{") result.push({ from, to: end < 0 ? source.length : end, kind, opening });
    if (end < 0) break;
    index = end;
  }
  return result;
}

export function unquoted(source: string): string {
  let quote = "";
  let escaped = false;
  // CodeMirror and Java source offsets both count UTF-16 code units.
  return source.split("").map(char => {
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      return " ";
    }
    if (char === "\"" || char === "'") { quote = char; return " "; }
    return char;
  }).join("");
}

export function functionReferences(source: string, functions: KnownFunction[], dialect: "modern" = "modern"): FunctionReference[] {
  const known = new Map(functions.flatMap(item =>
    [item.name, ...Array.from(item.aliases ?? []), ...(dialect === "modern" ? [modernName(item.name)] : [])]
      .map(name => [`${item.kind}:${name}`, item] as const)));
  const result: FunctionReference[] = [];
  for (const range of templateRanges(source)) {
    const code = unquoted(source.slice(range.from, range.to));
    const add = (name: string, offset: number, kind: "function" | "instruction") => {
      const item = known.get(`${kind}:${name}`);
      const from = range.from + offset;
      if (item && !result.some(reference => reference.from === from && reference.to === from + name.length &&
          reference.signature === item.typeSignature))
        result.push({ from, to: from + name.length,
          signature: item.typeSignature, functionName: item.name, functionKind: item.kind });
    };
    if (range.opening === "%(") {
      const directive = /^\s*([A-Za-z_][\w-]*)/.exec(code);
      if (directive) add(directive[1], directive[0].length - directive[1].length, "instruction");
    }
    for (const call of code.matchAll(/\(\s*([A-Za-z_][\w-]*|<=|>=|\/=|[+\-*/=<>])/g)) {
      add(call[1], (call.index ?? 0) + call[0].length - call[1].length, "function");
    }
    if (dialect === "modern" && range.opening !== "%(")
      for (const call of code.matchAll(/\b([A-Za-z_][\w-]*)\s*\(/g))
        add(call[1], call.index ?? 0, "function");
  }
  return result.sort((left, right) => left.from - right.from);
}
