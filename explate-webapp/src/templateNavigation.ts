import type { ExplateEnumConstant, ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import { functionReferences, modernName, templateRanges, unquoted } from "./templateSyntax";
import { linksFromParsedModern, parsedModernCompletion, parsedModernLinks } from "./modernEditorAnalysis";
import type { ParsedRange } from "./editorParserClient";
import { parseEditorInstruction, type Expression } from "@dev.hiconic/platescript";

export type TemplateLink = { from: number; to: number; path?: string; signature?: string; typeSignature?: string; functionName?: string; functionKind?: string; memberReceiverPath?: string; declarationFrom?: number };
export type TemplateCompletion = { from: number; options: { label: string; detail?: string; type: "property" | "function" | "member" }[] };

// A grouped expression keeps the type of its left operand for the temporal
// arithmetic shown in the guide. Keep the receiver separate from the member
// token so completion works before the call is complete.
function groupedTemporalReceiver(code: string): { path: string; prefix: string } | undefined {
  const match = /\(\s*([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*[+-]\s*TimeSpan\{[^{}]*\}\s*\)\.([A-Za-z_]\w*)?$/.exec(code);
  return match ? { path: match[1], prefix: match[2] ?? "" } : undefined;
}

const list = <T,>(value: Iterable<T> | null | undefined): T[] => value ? Array.from(value) : [];
const element = (signature: string) => signature.match(/<([^,>]+)/)?.[1] ?? signature;
const typeByName = (types: ExplateType[], name: string) => {
  const exact = types.find(type => type.signature === name);
  if (exact) return exact;
  const matches = types.filter(type => type.signature?.split(".").at(-1) === name);
  return matches.length && matches.every(type => type.signature === matches[0].signature) ? matches[0] : undefined;
};

function enclosingLiteralType(code: string, before: number, types: ExplateType[]): ExplateType | undefined {
  let depth = 0;
  for (let cursor = before - 1; cursor >= 0; cursor--) {
    if (code[cursor] === "}") depth++;
    else if (code[cursor] === "{") {
      if (depth) { depth--; continue; }
      const owner = /([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*$/.exec(code.slice(0, cursor));
      return owner ? typeByName(types, owner[1]) : undefined;
    }
  }
  return undefined;
}

function enumTypeAt(code: string, from: number, prefix: string, types: ExplateType[]): ExplateType | undefined {
  const owner = enclosingLiteralType(code, from, types);
  if (!owner) return;
  const candidates = list<ExplateProperty>(owner.properties).map(property => typeByName(types, property.typeSignature))
    .filter((type): type is ExplateType => Boolean(type && type.kind === "enum" &&
      list<ExplateEnumConstant>(type.enumConstants).some(item => item.name?.startsWith(prefix))));
  return candidates.length === 1 ? candidates[0] : undefined;
}

type ExpressionFrame = { start: number; bindings: Map<string, string> };

type Term = { text: string; from: number; to: number };

function formTerms(code: string, from: number, to: number): Term[] {
  const result: Term[] = [];
  let start = -1, depth = 0;
  for (let cursor = from; cursor <= to; cursor++) {
    const char = code[cursor] ?? " ";
    if (depth === 0 && (cursor === to || /\s/.test(char))) {
      if (start >= 0) result.push({ text: code.slice(start, cursor), from: start, to: cursor });
      start = -1;
    } else {
      if (start < 0) start = cursor;
      if (char === "(" || char === "[" || char === "{") depth++;
      else if (char === ")" || char === "]" || char === "}") depth = Math.max(0, depth - 1);
    }
  }
  return result;
}

function directiveTerms(code: string): Term[] {
  const call = /^\s*([A-Za-z_][\w-]*)\s*\(/.exec(code);
  if (!call || !code.trimEnd().endsWith(")")) return formTerms(code, 0, code.length);
  const terms: Term[] = [{ text: call[1], from: call[0].indexOf(call[1]), to: call[0].indexOf(call[1]) + call[1].length }];
  let start = call[0].length, depth = 0;
  const end = code.lastIndexOf(")");
  for (let cursor = start; cursor <= end; cursor++) {
    const ch = code[cursor];
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    if (cursor !== end && (ch !== "," || depth !== 0)) continue;
    const text = code.slice(start, cursor).trim();
    if (text) terms.push({ text, from: start, to: cursor });
    start = cursor + 1;
  }
  return terms;
}

function expressionBindings(code: string, base: Map<string, string>, functions: ExplateFunction[]): Map<string, string> {
  const frames: ExpressionFrame[] = [];
  const forms = new Map(functions.filter(item => item.kind === "function")
    .flatMap(item => [item.name, ...list(item.aliases)].map(name => [name, item] as const)));
  const visible = () => new Map([...base, ...frames.flatMap(frame => [...frame.bindings])]);
  const formAt = (frame: ExpressionFrame, end: number) => {
    const terms = formTerms(code, frame.start + 1, end);
    return { terms, definition: terms.length ? forms.get(terms[0].text) : undefined };
  };
  const refreshBodyBinding = (frame: ExpressionFrame, end: number) => {
    const { terms, definition } = formAt(frame, end);
    if (definition?.bindingLifetime !== "body" || definition.bindingNameArgument == null ||
        definition.bindingSourceArgument == null || definition.bindingBodyArgument == null) return;
    const name = terms[definition.bindingNameArgument + 1];
    const source = terms[definition.bindingSourceArgument + 1];
    if (!name || !source || end <= name.to || frame.bindings.has(name.text)) return;
    if (!/^[A-Za-z_]\w*$/.test(name.text) || !/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(source.text)) return;
    const path = canonicalPath(source.text, visible());
    if (path) frame.bindings.set(name.text, path);
  };
  for (let cursor = 0; cursor < code.length; cursor++) {
    if (code[cursor] === "(") {
      frames.push({ start: cursor, bindings: new Map() });
    } else if (code[cursor] === ")" && frames.length) {
      for (const frame of frames) refreshBodyBinding(frame, cursor);
      const completed = frames.pop()!;
      const { terms, definition } = formAt(completed, cursor);
      const parent = frames.at(-1);
      if (!parent || definition?.bindingLifetime !== "remainder" ||
          definition.bindingNameArgument == null || definition.bindingSourceArgument == null) continue;
      const parentStart = code.slice(parent.start + 1).trimStart();
      const parentForm = formAt(parent, cursor);
      if (!parentStart.startsWith("(") && !parentForm.definition?.allowsDeclarations) continue;
      const name = terms[definition.bindingNameArgument + 1]?.text;
      const source = terms[definition.bindingSourceArgument + 1]?.text;
      if (!name || !source || !/^[A-Za-z_]\w*$/.test(name)) continue;
      const path = canonicalPath(source, visible());
      if (path) parent.bindings.set(name, path);
    }
  }
  for (const frame of frames) refreshBodyBinding(frame, code.length);
  return visible();
}

function expressionPath(expression: Expression, bindings: Map<string, string>): string | undefined {
  if (expression.kind === "name") return bindings.get(expression.name);
  if (expression.kind === "property") {
    const owner = expressionPath(expression.receiver, bindings);
    return owner ? `${owner}.${expression.name}` : undefined;
  }
  return undefined;
}

export function bindingsAt(source: string, position: number, functions: ExplateFunction[],
    external: Record<string, string> = {}, dialect: "classic" | "modern" = "classic"): Map<string, string> {
  const scopes: Map<string, string>[] = [new Map([["input", "input"], ...Object.entries(external)])];
  const ranges = templateRanges(source.slice(0, position));
  for (const range of ranges) {
    if (range.opening !== "%(" || range.to >= position) continue;
    const code = unquoted(source.slice(range.from, range.to)).trim();
    const parsed = dialect === "modern" ? parseEditorInstruction(code).expression : undefined;
    if (parsed?.kind === "call" && parsed.name === "end" || dialect === "classic" && /^end\b/.test(code)) {
      if (scopes.length > 1) scopes.pop();
      continue;
    }
    if (dialect === "modern") {
      if (parsed?.kind === "bind") {
        const outer = new Map(scopes.flatMap(scope => [...scope]));
        const path = expressionPath(parsed.value, outer);
        if (path) scopes.at(-1)?.set(parsed.name, path);
      }
    }
    const terms = directiveTerms(code);
    const form = functions.find(item => item.kind === "instruction" &&
      [item.name, modernName(item.name), ...list(item.aliases)].includes(terms[0]?.text));
    if (!form?.blockStart) continue;
    const outer = (name: string) => {
      for (let index = scopes.length - 1; index >= 0; index--) {
        const path = scopes[index].get(name);
        if (path) return path;
      }
      return undefined;
    };
    const name = parsed?.kind === "forEach" ? parsed.name
      : (form.bindingNameArgument == null ? undefined : terms[form.bindingNameArgument + 1]?.text);
    const sourcePath = parsed?.kind === "forEach" ? expressionPath(parsed.source, new Map(scopes.flatMap(scope => [...scope])))
      : (form.bindingSourceArgument == null ? undefined : terms[form.bindingSourceArgument + 1]?.text);
    const [root, ...parts] = sourcePath?.split(".") ?? [];
    const base = parsed?.kind === "forEach" ? root : root ? outer(root) : undefined;
    scopes.push(new Map(name && base && /^[A-Za-z_]\w*$/.test(name)
      ? [[name, [base, ...parts].join(".")]] : []));
  }
  const bindings = new Map(scopes.flatMap(scope => [...scope]));
  const active = ranges.at(-1);
  if (active && active.to === position) {
    const code = unquoted(source.slice(active.from, position));
    return dialect === "modern" ? bindings : expressionBindings(code, bindings, functions);
  }
  return bindings;
}

export function canonicalPath(path: string, bindings: Map<string, string>): string | undefined {
  const [root, ...parts] = path.split(".");
  const base = bindings.get(root);
  return base ? [base, ...parts].join(".") : undefined;
}

export function linksIn(source: string, functions: ExplateFunction[], external: Record<string, string> = {}, dialect: "classic" | "modern" = "classic", types: ExplateType[] = [], rootType?: string, preParsed?: ParsedRange[]): TemplateLink[] {
  if (preParsed && dialect === "modern")
    return linksFromParsedModern(source, preParsed, types, functions, rootType,
      position => bindingsAt(source, position, functions, external, dialect));
  if (dialect === "modern") return parsedModernLinks(source, types, functions, rootType,
    position => bindingsAt(source, position, functions, external, dialect)).links;
  const ranges = templateRanges(source);
  const references = functionReferences(source, functions, dialect);
  const links: TemplateLink[] = references.map(item => ({ ...item }));
  for (const range of ranges) {
    const code = unquoted(source.slice(range.from, range.to));
    for (const match of code.matchAll(/\b[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\b/g)) {
      const offset = match.index ?? 0;
      if (code[offset - 1] === ".") continue;
      const wordFrom = range.from + offset;
      const bindings = bindingsAt(source, wordFrom, functions, external, dialect);
      if (references.some(item => wordFrom >= item.from && wordFrom < item.to)) continue;
      if (!canonicalPath(match[0], bindings)) continue;
      let segmentFrom = wordFrom;
      const parts = match[0].split(".");
      for (let index = 0; index < parts.length; index++) {
        const segment = parts[index];
        links.push({ from: segmentFrom, to: segmentFrom + segment.length,
          path: canonicalPath(parts.slice(0, index + 1).join("."), bindings) });
        segmentFrom += segment.length + 1;
      }
    }
  }
  return links;
}

export async function completionAt(source: string, position: number, rootType: string | undefined,
    modelTypes: ExplateType[], functions: ExplateFunction[], resolveType?: (signature: string) => Promise<ExplateType>,
    external: Record<string, string> = {}, dialect: "classic" | "modern" = "classic", parsedExpression?: Expression): Promise<TemplateCompletion | undefined> {
  if (dialect === "modern") {
    const parsed = await parsedModernCompletion(source, position, rootType, modelTypes, functions, resolveType,
      at => bindingsAt(source, at, functions, external, dialect), parsedExpression);
    if (parsed?.options.length) return parsed;
    if (parsedExpression) return parsed;
  }
  const active = templateRanges(source.slice(0, position)).at(-1);
  if (!active || active.to !== position) return;
  const code = unquoted(source.slice(active.from, position));
  const reflected = async (signature: string | undefined) => signature
    ? modelTypes.find(item => item.signature === signature)
      ?? (resolveType ? await resolveType(signature).catch(() => undefined) : undefined)
    : undefined;
  const enumLiteral = /(?:(\b[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)?)::([A-Za-z_]\w*)?$/.exec(code);
  if (enumLiteral) {
    const type = enumLiteral[1] ? typeByName(modelTypes, enumLiteral[1]) ?? await reflected(enumLiteral[1])
      : enumTypeAt(code, enumLiteral.index, enumLiteral[2] ?? "", modelTypes);
    if (type?.kind === "enum") return { from: position - (enumLiteral[2]?.length ?? 0),
      options: list<ExplateEnumConstant>(type.enumConstants).map(item => ({ label: item.name, detail: type.signature, type: "property" as const })) };
  }
  const path = code.match(/(?:^|[^\w.])([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\.([A-Za-z_]\w*)?$/);
  const grouped = groupedTemporalReceiver(code);
  const receiverPath = grouped?.path ?? path?.[1];
  const canonical = receiverPath && canonicalPath(receiverPath, bindingsAt(source, position, functions, external, dialect));
  if (receiverPath && canonical) {
    let signature = rootType;
    for (const part of canonical.split(".").slice(1)) {
      let type = await reflected(signature);
      // A loop binding points at its collection, while the variable refers to an element.
      if (!list<ExplateProperty>(type?.properties).some(item => item.name === part) && signature)
        type = await reflected(element(signature));
      signature = list<ExplateProperty>(type?.properties).find(item => item.name === part)?.typeSignature;
    }
    if (receiverPath.split(".")[0] !== "input") signature = element(signature ?? "");
    const type = await reflected(signature);
    const options: TemplateCompletion["options"] = [
      ...list<ExplateProperty>(type?.properties).map(item => ({ label: item.name, detail: item.typeSignature,
        type: "property" as const })),
      ...(dialect === "modern" ? list<ExplateFunction>(type?.memberFunctions).map(item => ({
        label: `${item.name}()`, detail: item.resultType, type: "member" as const
      })) : [])
    ];
    return options.length ? { from: position - (grouped?.prefix.length ?? path?.[2]?.length ?? 0), options } : undefined;
  }
  const call = code.match(dialect === "modern" ? /(?:^|[=,(|;{}:?])\s*([\w+*/=<>-]*)$/ : /(?:^|\()\s*([\w+*/=<>-]*)$/);
  if (call) {
    const options: TemplateCompletion["options"] = list(functions).filter(item => active.opening === "%(" ? item.kind === "instruction"
      : dialect === "modern" ? item.kind === "function" || item.kind === "declaration" : item.kind !== "instruction")
      .flatMap(item => [...new Set([dialect === "modern" ? modernName(item.name) : item.name, ...list(item.aliases)])]
        .map(label => ({ label, detail: item.exampleSyntax, type: "function" as const })));
    if (active.opening !== "%(") for (const [name, path] of bindingsAt(source, position, functions, external, dialect))
      options.push({ label: name, detail: path, type: "property" as const });
    return options.length ? { from: position - call[1].length, options } : undefined;
  }
}
