import { parseEditorExpression, parseExpression, smallestExpressionAt, type Expression } from "@dev.hiconic/platescript";
import type { ExplateEnumConstant, ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import { templateRanges } from "./templateSyntax";
import type { TemplateCompletion, TemplateLink } from "./templateNavigation";
import type { ParsedRange } from "./editorParserClient";

type SymbolInfo = { signature?: string; path?: string; declarationFrom?: number };
type Scope = Map<string, SymbolInfo>;
type ValueInfo = { signature?: string; path?: string };
const values = <T,>(items: Iterable<T> | null | undefined): T[] => items ? Array.from(items) : [];
const part = (signature: string, index = 0): string | undefined => {
  const open = signature.indexOf("<");
  if (open < 0 || !signature.endsWith(">")) return;
  const arguments_: string[] = [];
  let depth = 0, start = open + 1;
  for (let cursor = start; cursor < signature.length - 1; cursor++) {
    if (signature[cursor] === "<") depth++;
    else if (signature[cursor] === ">") depth--;
    else if (signature[cursor] === "," && depth === 0) {
      arguments_.push(signature.slice(start, cursor).trim());
      start = cursor + 1;
    }
  }
  arguments_.push(signature.slice(start, -1).trim());
  return arguments_[index];
};
const shortName = (signature: string) => signature.split(".").at(-1);

class Semantics {
  constructor(readonly source: string, readonly types: ExplateType[], readonly functions: ExplateFunction[],
      readonly rootType: string | undefined) {}

  type(signature: string | undefined): ExplateType | undefined {
    if (!signature) return;
    return this.types.find(type => type.signature === signature) ??
      (() => { const matches = this.types.filter(type => shortName(type.signature) === signature);
        return matches.length === 1 ? matches[0] : undefined; })();
  }
  property(signature: string | undefined, name: string): ExplateProperty | undefined {
    return values<ExplateProperty>(this.type(signature)?.properties).find(property => property.name === name);
  }
  member(signature: string | undefined, name: string): ExplateFunction | undefined {
    return values<ExplateFunction>(this.type(signature)?.memberFunctions).find(member => member.name === name);
  }
  function(name: string): ExplateFunction | undefined {
    return this.functions.find(item => item.kind !== "instruction" &&
      (item.name === name || values<string>(item.aliases).includes(name)));
  }
  pathType(path: string | undefined): string | undefined {
    if (!path) return;
    const steps = path.split(".");
    let signature = this.rootType;
    for (const step of steps.slice(1)) {
      let property = this.property(signature, step);
      if (!property) property = this.property(part(signature ?? ""), step);
      signature = property?.typeSignature;
    }
    return signature;
  }
  initial(bindings: Map<string, string>): Scope {
    const scope: Scope = new Map();
    for (const [name, path] of bindings) scope.set(name, { path, signature: this.pathType(path) });
    scope.set("input", { path: "input", signature: this.rootType });
    return scope;
  }
  infer(node: Expression, scope: Scope): ValueInfo {
    switch (node.kind) {
      case "name": return scope.get(node.name) ?? {};
      case "property": {
        const receiver = this.infer(node.receiver, scope);
        const property = this.property(receiver.signature, node.name) ?? this.property(part(receiver.signature ?? ""), node.name);
        return { signature: property?.typeSignature, path: receiver.path ? `${receiver.path}.${node.name}` : undefined };
      }
      case "index": {
        const receiver = this.infer(node.receiver, scope);
        return { signature: part(receiver.signature ?? "", receiver.signature?.startsWith("map<") ? 1 : 0),
          path: receiver.path };
      }
      case "call": {
        const receiver = node.receiver ? this.infer(node.receiver, scope) : undefined;
        const definition = receiver ? this.member(receiver.signature, node.name) : this.function(node.name);
        return { signature: definition?.resultType, path: receiver?.path };
      }
      case "typed": return { signature: this.type(node.typeName)?.signature ?? node.typeName };
      case "enum": return { signature: node.typeName ? this.type(node.typeName)?.signature : undefined };
      case "typedCollection": return { signature: `${node.collection}<${node.elementType}>` };
      case "array": return { signature: "list<object>" };
      case "literal": return { signature: node.value instanceof Date ? "date" : typeof node.value };
      case "binary": {
        const left = this.infer(node.left, scope);
        const operator = values<ExplateFunction>(this.type(left.signature)?.memberFunctions)
          .find(item => item.operatorSymbol === node.operator);
        return { signature: operator?.resultType ?? left.signature, path: left.path };
      }
      case "unary": return this.infer(node.operand, scope);
      case "conditional": case "ifStatement": return this.infer(node.yes, scope);
      case "bind": return { signature: node.typeName ?? this.infer(node.value, scope).signature };
      case "assign": return this.infer(node.value, scope);
      case "block": return node.expressions.length ? this.infer(node.expressions.at(-1)!, scope) : {};
      default: return {};
    }
  }
  binding(node: Extract<Expression, {kind: "bind"}>, scope: Scope): SymbolInfo {
    const value = this.infer(node.value, scope);
    const keyword = node.mutable ? "let" : "const";
    const at = this.source.indexOf(node.name, node.range.from + keyword.length);
    return { signature: node.typeName ?? value.signature, path: value.path,
      declarationFrom: at >= 0 && at < node.value.range.from ? at : node.range.from };
  }
  loopBinding(node: Extract<Expression, {kind: "forEach"}>, scope: Scope): SymbolInfo {
    const source = this.infer(node.source, scope);
    const header = this.source.slice(node.range.from, node.source.range.from);
    const at = header.indexOf(node.name, "foreach".length);
    return { signature: part(source.signature ?? ""), path: source.path,
      declarationFrom: at < 0 ? node.range.from : node.range.from + at };
  }
  token(from: number, to: number, text: string): number {
    const at = this.source.indexOf(text, from);
    return at >= 0 && at + text.length <= to ? at : -1;
  }
  link(node: Expression, scope: Scope, links: TemplateLink[], expected?: string): void {
    const add = (from: number, to: number, value: Omit<TemplateLink, "from" | "to">) => {
      if (from >= 0 && to > from) links.push({ from, to, ...value });
    };
    switch (node.kind) {
      case "block": {
        const inner = new Map(scope);
        for (const expression of node.expressions) {
          this.link(expression, inner, links);
          if (expression.kind === "bind") inner.set(expression.name, this.binding(expression, inner));
          if (expression.kind === "declare") inner.set(expression.definition.name,
            { signature: expression.definition.resultType, declarationFrom: expression.range.from });
        }
        return;
      }
      case "bind": {
        const keyword = node.mutable ? "let" : "const";
        const form = this.function(keyword);
        if (form && this.source.slice(node.range.from, node.range.from + keyword.length) === keyword)
          add(node.range.from, node.range.from + keyword.length,
            { signature: form.typeSignature, functionName: form.name, functionKind: "function" });
        this.link(node.value, scope, links);
        return;
      }
      case "name": {
        const symbol = scope.get(node.name);
        if (symbol?.path) add(node.range.from, node.range.to, { path: symbol.path });
        else if (symbol?.declarationFrom !== undefined)
          add(node.range.from, node.range.to, { declarationFrom: symbol.declarationFrom });
        return;
      }
      case "property": {
        this.link(node.receiver, scope, links);
        const receiver = this.infer(node.receiver, scope);
        const from = node.range.to - node.name.length;
        if (receiver.path) add(from, node.range.to, { path: `${receiver.path}.${node.name}` });
        else {
          const property = this.property(receiver.signature, node.name);
          if (property) add(from, node.range.to, { typeSignature: property.typeSignature });
        }
        return;
      }
      case "call": {
        if (node.receiver) this.link(node.receiver, scope, links);
        const receiver = node.receiver ? this.infer(node.receiver, scope) : undefined;
        const definition = receiver ? this.member(receiver.signature, node.name) : this.function(node.name);
        const from = node.receiver ? this.token(node.receiver.range.to, node.range.to, node.name) : node.range.from;
        if (definition) add(from, from + node.name.length,
          { signature: definition.typeSignature, functionName: definition.name, functionKind: receiver ? "member" : "function" });
        else if (receiver?.path) add(from, from + node.name.length,
          { memberReceiverPath: receiver.path, functionName: node.name, functionKind: "member" });
        else if (scope.get(node.name)?.declarationFrom !== undefined)
          add(from, from + node.name.length, { declarationFrom: scope.get(node.name)!.declarationFrom });
        for (const argument of node.args) this.link(argument, scope, links);
        return;
      }
      case "typed": {
        const type = this.type(node.typeName);
        if (type) add(node.range.from, node.range.from + node.typeName.length, { typeSignature: type.signature });
        const enumTypes = values<ExplateProperty>(type?.properties).map(property => this.type(property.typeSignature))
          .filter((candidate): candidate is ExplateType => candidate?.kind === "enum");
        const uniqueEnum = enumTypes.length === 1 ? enumTypes[0].signature : undefined;
        for (const argument of node.positional) this.link(argument, scope, links, uniqueEnum);
        for (const [name, argument] of Object.entries(node.named))
          this.link(argument, scope, links, this.property(type?.signature, name)?.typeSignature);
        return;
      }
      case "enum": {
        const type = this.type(node.typeName ?? expected);
        if (type?.kind !== "enum" || !values<ExplateEnumConstant>(type.enumConstants).some(item => item.name === node.constant)) return;
        if (node.typeName) add(node.range.from, node.range.from + node.typeName.length, { typeSignature: type.signature });
        add(node.range.to - node.constant.length, node.range.to, { typeSignature: type.signature });
        return;
      }
      case "forEach": {
        const form = this.function("foreach");
        if (form) add(node.range.from, node.range.from + 7,
          { signature: form.typeSignature, functionName: form.name, functionKind: "function" });
        this.link(node.source, scope, links);
        const binding = this.loopBinding(node, scope);
        add(binding.declarationFrom!, binding.declarationFrom! + node.name.length,
          binding.path ? { path: binding.path } : { declarationFrom: binding.declarationFrom });
        const nested = new Map(scope); nested.set(node.name, binding);
        this.link(node.body, nested, links);
        return;
      }
      case "binary": {
        this.link(node.left, scope, links); this.link(node.right, scope, links);
        const left = this.infer(node.left, scope);
        const operator = values<ExplateFunction>(this.type(left.signature)?.memberFunctions)
          .find(item => item.operatorSymbol === node.operator) ?? this.function(node.operator);
        const from = this.token(node.left.range.to, node.right.range.from, node.operator);
        if (operator) add(from, from + node.operator.length,
          { signature: operator.typeSignature, functionName: operator.name, functionKind: operator.kind ?? "function" });
        return;
      }
      case "ifStatement": case "while": case "repeat": case "switch": {
        const form = this.function(node.kind === "ifStatement" ? "if" : node.kind);
        const keyword = node.kind === "ifStatement" ? "if" : node.kind;
        if (form) add(node.range.from, node.range.from + keyword.length,
          { signature: form.typeSignature, functionName: form.name, functionKind: "function" });
        break;
      }
    }
    for (const child of children(node)) this.link(child, scope, links);
  }
  scopeAt(node: Expression, position: number, scope: Scope): Scope {
    if (node.kind === "block") {
      const current = new Map(scope);
      for (const expression of node.expressions) {
        if (expression.range.from > position) break;
        if (expression.range.from <= position && position <= expression.range.to)
          return this.scopeAt(expression, position, current);
        if (expression.kind === "bind") current.set(expression.name, this.binding(expression, current));
        if (expression.kind === "declare") current.set(expression.definition.name,
          { signature: expression.definition.resultType, declarationFrom: expression.range.from });
      }
      return current;
    }
    if (node.kind === "forEach" && position >= node.body.range.from) {
      const nested = new Map(scope); nested.set(node.name, this.loopBinding(node, scope));
      return this.scopeAt(node.body, position, nested);
    }
    for (const child of children(node))
      if (child.range.from <= position && position <= child.range.to) return this.scopeAt(child, position, scope);
    return scope;
  }
}

function children(node: Expression): Expression[] {
  switch (node.kind) {
    case "assign": return [node.target, node.value];
    case "ifStatement": return [node.test, node.yes, ...(node.no ? [node.no] : [])];
    case "while": return [node.test, node.body];
    case "repeat": return [node.count, node.body];
    case "switch": return [node.selector, ...node.choices.flatMap(choice => [...(choice.value ? [choice.value] : []), choice.body])];
    case "array": case "typedCollection": return node.elements;
    case "index": return [node.receiver, node.index];
    case "unary": return [node.operand];
    case "conditional": return [node.test, node.yes, node.no];
    default: return [];
  }
}

export function parsedModernLinks(source: string, types: ExplateType[], functions: ExplateFunction[],
    rootType: string | undefined, bindingsAt: (position: number) => Map<string, string>):
    { links: TemplateLink[]; parsed: {from: number; to: number}[] } {
  const semantics = new Semantics(source, types, functions, rootType);
  const links: TemplateLink[] = [], parsed: {from: number; to: number}[] = [];
  for (const range of templateRanges(source)) {
    if (range.opening === "%(") continue;
    const result = parseExpression(source.slice(range.from, range.to), range.from);
    if (!result.value) continue;
    parsed.push(range);
    semantics.link(result.value, semantics.initial(bindingsAt(range.from)), links);
  }
  return { links, parsed };
}

export function linksFromParsedModern(source: string, parsed: ParsedRange[], types: ExplateType[],
    functions: ExplateFunction[], rootType: string | undefined,
    bindingsAt: (position: number) => Map<string, string>): TemplateLink[] {
  const semantics = new Semantics(source, types, functions, rootType);
  const links: TemplateLink[] = [];
  for (const range of parsed)
    semantics.link(range.expression, semantics.initial(bindingsAt(range.from)), links);
  return links;
}

export async function parsedModernCompletion(source: string, position: number, rootType: string | undefined,
    types: ExplateType[], functions: ExplateFunction[], resolveType: ((signature: string) => Promise<ExplateType>) | undefined,
    bindingsAt: (position: number) => Map<string, string>, parsedExpression?: Expression): Promise<TemplateCompletion | undefined> {
  const active = templateRanges(source.slice(0, position)).at(-1);
  if (!active || active.to !== position || active.opening === "%(") return;
  const semantics = new Semantics(source, types, functions, rootType);
  const expression = parsedExpression ?? parseEditorExpression(source.slice(active.from, position), active.from).expression;
  if (!expression) return;
  const scope = semantics.scopeAt(expression, position, semantics.initial(bindingsAt(active.from)));
  const selected = smallestExpressionAt(expression, position);
  if (!selected) return;
  if (selected.kind === "property") {
    const receiver = semantics.infer(selected.receiver, scope);
    const type = semantics.type(receiver.signature) ?? (receiver.signature && resolveType
      ? await resolveType(receiver.signature).catch(() => undefined) : undefined);
    if (!type) return;
    const prefix = selected.name === "__plate_cursor__" ? "" : selected.name;
    return { from: position - prefix.length, options: [
      ...values<ExplateProperty>(type.properties).map(item => ({ label: item.name, detail: item.typeSignature,
        type: "property" as const })),
      ...values<ExplateFunction>(type.memberFunctions).map(item => ({ label: `${item.name}()`, detail: item.resultType,
        type: "member" as const }))] };
  }
  if (selected.kind === "name" || selected.kind === "call") {
    const prefix = selected.kind === "name" ? selected.name : selected.name;
    return { from: position - (prefix === "__plate_cursor__" ? 0 : prefix.length), options: [
      ...values(functions).filter(item => item.kind !== "instruction")
        .map(item => ({ label: item.name, detail: item.exampleSyntax, type: "function" as const })),
      ...[...scope].map(([name, value]) => ({ label: name, detail: value.signature ?? value.path,
        type: "property" as const }))] };
  }
}
