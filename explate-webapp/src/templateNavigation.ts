import type { ExplateEnumConstant, ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import { modernName, templateRanges, unquoted } from "./templateSyntax";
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

function expressionPath(expression: Expression, bindings: Map<string, string>): string | undefined {
  if (expression.kind === "name") return bindings.get(expression.name);
  if (expression.kind === "property") {
    const owner = expressionPath(expression.receiver, bindings);
    return owner ? `${owner}.${expression.name}` : undefined;
  }
  return undefined;
}

export function bindingsAt(source: string, position: number, functions: ExplateFunction[],
    external: Record<string, string> = {}, dialect: "modern" = "modern"): Map<string, string> {
  const scopes: Map<string, string>[] = [new Map([["input", "input"], ...Object.entries(external)])];
  const ranges = templateRanges(source.slice(0, position));
  for (const range of ranges) {
    if (range.opening !== "%(" || range.to >= position) continue;
    const code = unquoted(source.slice(range.from, range.to)).trim();
    const parsed = dialect === "modern" ? parseEditorInstruction(code).expression : undefined;
    if (parsed?.kind === "call" && parsed.name === "end") {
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
    if (!form?.blockStart && parsed?.kind !== "forEach") continue;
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
    const bindingPath = base ? [base, ...parts].join(".") : undefined;
    if (parsed?.kind === "forEach" && parsed.valueName && bindingPath) {
      scopes.push(new Map([[parsed.name, `@map-key:${bindingPath}`],
        [parsed.valueName, `@map-value:${bindingPath}`]]));
    } else {
      scopes.push(new Map(name && bindingPath && /^[A-Za-z_]\w*$/.test(name)
        ? [[name, bindingPath]] : []));
    }
  }
  const bindings = new Map(scopes.flatMap(scope => [...scope]));
  return bindings;
}

export function canonicalPath(path: string, bindings: Map<string, string>): string | undefined {
  const [root, ...parts] = path.split(".");
  const base = bindings.get(root);
  return base ? [base, ...parts].join(".") : undefined;
}

export function linksIn(source: string, functions: ExplateFunction[], external: Record<string, string> = {}, dialect: "modern" = "modern", types: ExplateType[] = [], rootType?: string, preParsed?: ParsedRange[]): TemplateLink[] {
  if (preParsed)
    return linksFromParsedModern(source, preParsed, types, functions, rootType,
      position => bindingsAt(source, position, functions, external, dialect));
  return parsedModernLinks(source, types, functions, rootType,
    position => bindingsAt(source, position, functions, external, dialect)).links;
}

export async function completionAt(source: string, position: number, rootType: string | undefined,
    modelTypes: ExplateType[], functions: ExplateFunction[], resolveType?: (signature: string) => Promise<ExplateType>,
    external: Record<string, string> = {}, dialect: "modern" = "modern", parsedExpression?: Expression): Promise<TemplateCompletion | undefined> {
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
