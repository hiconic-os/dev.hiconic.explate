import { expressionChildren, parseEditorExpression, parseEditorInstruction, parseExpression, smallestExpressionAt, type Expression } from "@dev.hiconic/platescript";
import type { ExplateEnumConstant, ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import { modernName, templateRanges } from "./templateSyntax";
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
        return new Set(matches.map(type => type.signature)).size === 1 ? matches[0] : undefined; })();
  }
  property(signature: string | undefined, name: string): ExplateProperty | undefined {
    return values<ExplateProperty>(this.type(signature)?.properties).find(property => property.name === name);
  }
  member(signature: string | undefined, name: string): ExplateFunction | undefined {
    return values<ExplateFunction>(this.type(signature)?.memberFunctions).find(member => member.name === name);
  }
  function(name: string): ExplateFunction | undefined {
    return this.functions.find(item => (item.kind === "function" || item.kind === "declaration") &&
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
    for (const [name, path] of bindings) {
      if (path.startsWith("@map-key:") || path.startsWith("@map-value:")) {
        const key = path.startsWith("@map-key:");
        const source = path.slice(key ? "@map-key:".length : "@map-value:".length);
        scope.set(name, { signature: part(this.pathType(source) ?? "", key ? 0 : 1) });
      } else scope.set(name, { path, signature: this.pathType(path) });
    }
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
    const at = this.position(node, "declaration")?.from ?? -1;
    return { signature: node.typeName ?? value.signature, path: value.path,
      declarationFrom: at >= 0 && at < node.value.range.from ? at : node.range.from };
  }
  loopBinding(node: Extract<Expression, {kind: "forEach"}>, scope: Scope, index = 0): SymbolInfo {
    const source = this.infer(node.source, scope);
    const at = node.syntax?.filter(span => span.role === "declaration")[index]?.range.from ?? -1;
    return { signature: part(source.signature ?? "", node.valueName ? index : 0), path: node.valueName ? undefined : source.path,
      declarationFrom: at < 0 ? node.range.from : at };
  }
  callBinding(node: Extract<Expression, {kind: "call"}>, scope: Scope, definition: ExplateFunction | undefined):
      { body: number; scope: Scope } | undefined {
    if (node.receiver || definition?.bindingLifetime !== "body" || definition.bindingNameArgument == null ||
        definition.bindingSourceArgument == null || definition.bindingBodyArgument == null) return;
    const name = node.args[definition.bindingNameArgument];
    const source = node.args[definition.bindingSourceArgument];
    if (name?.kind !== "name" || !source || !node.args[definition.bindingBodyArgument]) return;
    const value = this.infer(source, scope);
    const nested = new Map(scope);
    nested.set(name.name, { signature: part(value.signature ?? ""), path: value.path,
      declarationFrom: name.range.from });
    return { body: definition.bindingBodyArgument, scope: nested };
  }
  position(node: Expression, role: string) { return node.syntax?.find(span => span.role === role)?.range; }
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
        const range = this.position(node, "keyword");
        if (form && range)
          add(range.from, range.to,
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
        const range = this.position(node, "property");
        if (!range) return;
        if (receiver.path) add(range.from, range.to, { path: `${receiver.path}.${node.name}` });
        else {
          const property = this.property(receiver.signature, node.name);
          if (property) add(range.from, range.to, { typeSignature: property.typeSignature });
        }
        return;
      }
      case "call": {
        if (node.receiver) this.link(node.receiver, scope, links);
        const receiver = node.receiver ? this.infer(node.receiver, scope) : undefined;
        const definition = receiver ? this.member(receiver.signature, node.name) : this.function(node.name);
        const range = this.position(node, node.receiver ? "member" : "function");
        if (!range) return;
        if (definition) add(range.from, range.to,
          { signature: definition.typeSignature, functionName: definition.name, functionKind: receiver ? "member" : "function" });
        else if (receiver?.path) add(range.from, range.to,
          { memberReceiverPath: receiver.path, functionName: node.name, functionKind: "member" });
        else if (scope.get(node.name)?.declarationFrom !== undefined)
          add(range.from, range.to, { declarationFrom: scope.get(node.name)!.declarationFrom });
        const binding = this.callBinding(node, scope, definition);
        for (let index = 0; index < node.args.length; index++) {
          if (binding && index === definition?.bindingNameArgument) continue;
          this.link(node.args[index], binding && index === binding.body ? binding.scope : scope, links);
        }
        return;
      }
      case "typed": {
        const type = this.type(node.typeName);
        const range = this.position(node, "type");
        if (type && range) add(range.from, range.to, { typeSignature: type.signature });
        const enumTypes = values<ExplateProperty>(type?.properties).map(property => this.type(property.typeSignature))
          .filter((candidate): candidate is ExplateType => candidate?.kind === "enum");
        const uniqueEnum = enumTypes.length === 1 ? enumTypes[0].signature : undefined;
        for (const argument of node.positional) this.link(argument, scope, links, uniqueEnum);
        for (const [name, argument] of Object.entries(node.named))
          this.link(argument, scope, links, this.property(type?.signature, name)?.typeSignature);
        return;
      }
      case "typedCollection": {
        const [collection, element] = node.syntax?.filter(span => span.role === "type") ?? [];
        const collectionType = this.type(`${node.collection}<object>`) ?? this.type(`${node.collection}<${node.elementType}>`);
        const elementType = this.type(node.elementType);
        if (collection && collectionType) add(collection.range.from, collection.range.to,
          { typeSignature: collectionType.signature });
        if (element && elementType) add(element.range.from, element.range.to,
          { typeSignature: elementType.signature });
        for (const expression of node.elements) this.link(expression, scope, links, node.elementType);
        return;
      }
      case "enum": {
        const type = this.type(node.typeName ?? expected);
        if (type?.kind !== "enum" || !values<ExplateEnumConstant>(type.enumConstants).some(item => item.name === node.constant)) return;
        const owner = this.position(node, "type"), constant = this.position(node, "enum");
        if (node.typeName && owner) add(owner.from, owner.to, { typeSignature: type.signature });
        if (constant) add(constant.from, constant.to, { typeSignature: type.signature });
        return;
      }
      case "forEach": {
        const form = this.function("foreach");
        const keyword = this.position(node, "keyword");
        if (form && keyword) add(keyword.from, keyword.to,
          { signature: form.typeSignature, functionName: form.name, functionKind: "function" });
        this.link(node.source, scope, links);
        const binding = this.loopBinding(node, scope);
        add(binding.declarationFrom!, binding.declarationFrom! + node.name.length,
          binding.path ? { path: binding.path } : { declarationFrom: binding.declarationFrom });
        const nested = new Map(scope); nested.set(node.name, binding);
        if (node.valueName) {
          const value = this.loopBinding(node, scope, 1);
          add(value.declarationFrom!, value.declarationFrom! + node.valueName.length,
            { declarationFrom: value.declarationFrom });
          nested.set(node.valueName, value);
        }
        this.link(node.body, nested, links);
        return;
      }
      case "repeat": {
        const form = this.function("repeat");
        const keyword = this.position(node, "keyword");
        if (form && keyword) add(keyword.from, keyword.to,
          { signature: form.typeSignature, functionName: form.name, functionKind: "function" });
        this.link(node.count, scope, links);
        const nested = new Map(scope);
        const declaration = this.position(node, "declaration");
        if (node.indexName && declaration) {
          nested.set(node.indexName, { signature: "integer", declarationFrom: declaration.from });
          add(declaration.from, declaration.to, { declarationFrom: declaration.from });
        }
        this.link(node.body, nested, links);
        return;
      }
      case "binary": {
        this.link(node.left, scope, links); this.link(node.right, scope, links);
        const left = this.infer(node.left, scope);
        const operator = values<ExplateFunction>(this.type(left.signature)?.memberFunctions)
          .find(item => item.operatorSymbol === node.operator) ?? this.function(node.operator);
        const range = this.position(node, "operator");
        if (operator && range) add(range.from, range.to,
          { signature: operator.typeSignature, functionName: operator.name, functionKind: operator.kind ?? "function" });
        return;
      }
      case "index": {
        this.link(node.receiver, scope, links); this.link(node.index, scope, links);
        const receiver = this.infer(node.receiver, scope);
        const operator = values<ExplateFunction>(this.type(receiver.signature)?.memberFunctions)
          .find(item => item.operatorSymbol === "[]");
        const range = this.position(node, "operator");
        if (operator && range) add(range.from, range.to,
          { signature: operator.typeSignature, functionName: operator.name, functionKind: "member" });
        else if (receiver.path && range) add(range.from, range.to,
          { memberReceiverPath: receiver.path, functionName: "[]", functionKind: "member" });
        return;
      }
      case "unary": {
        this.link(node.operand, scope, links);
        const operator = this.function(node.operator);
        const range = this.position(node, "operator");
        if (operator && range) add(range.from, range.to,
          { signature: operator.typeSignature, functionName: operator.name, functionKind: "function" });
        return;
      }
      case "conditional": {
        this.link(node.test, scope, links); this.link(node.yes, scope, links); this.link(node.no, scope, links);
        const operator = this.functions.find(item => item.operatorSymbol === "?:");
        const range = this.position(node, "operator");
        if (operator && range) add(range.from, range.to,
          { signature: operator.typeSignature, functionName: operator.name, functionKind: "function" });
        return;
      }
      case "ifStatement": case "while": case "switch": {
        const form = this.function(node.kind === "ifStatement" ? "if" : node.kind);
        const keyword = this.position(node, "keyword");
        if (form && keyword) add(keyword.from, keyword.to,
          { signature: form.typeSignature, functionName: form.name, functionKind: "function" });
        break;
      }
    }
    for (const child of expressionChildren(node)) this.link(child, scope, links);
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
      if (node.valueName) nested.set(node.valueName, this.loopBinding(node, scope, 1));
      return this.scopeAt(node.body, position, nested);
    }
    if (node.kind === "repeat" && node.indexName && position >= node.body.range.from) {
      const nested = new Map(scope);
      nested.set(node.indexName, { signature: "integer", declarationFrom: this.position(node, "declaration")?.from });
      return this.scopeAt(node.body, position, nested);
    }
    if (node.kind === "call") {
      const receiver = node.receiver ? this.infer(node.receiver, scope) : undefined;
      const definition = receiver ? this.member(receiver.signature, node.name) : this.function(node.name);
      const binding = this.callBinding(node, scope, definition);
      const body = binding && node.args[binding.body];
      if (body && body.range.from <= position && position <= body.range.to)
        return this.scopeAt(body, position, binding.scope);
    }
    for (const child of expressionChildren(node))
      if (child.range.from <= position && position <= child.range.to) return this.scopeAt(child, position, scope);
    return scope;
  }
}

function parentOf(root: Expression, child: Expression): Expression | undefined {
  for (const candidate of expressionChildren(root)) {
    if (candidate === child) return root;
    const parent = parentOf(candidate, child);
    if (parent) return parent;
  }
  return undefined;
}

export function parsedModernLinks(source: string, types: ExplateType[], functions: ExplateFunction[],
    rootType: string | undefined, bindingsAt: (position: number) => Map<string, string>):
    { links: TemplateLink[]; parsed: {from: number; to: number}[] } {
  const semantics = new Semantics(source, types, functions, rootType);
  const links: TemplateLink[] = [], parsed: {from: number; to: number}[] = [];
  for (const range of templateRanges(source)) {
    const code = source.slice(range.from, range.to);
    const instruction = range.opening === "%(" ? parseEditorInstruction(code, range.from) : undefined;
    const result = instruction ? { value: instruction.expression } : parseExpression(code, range.from);
    if (!result.value) continue;
    parsed.push(range);
    const before = links.length;
    semantics.link(result.value, semantics.initial(bindingsAt(range.from)), links);
    if (instruction?.nameRange) {
      const { from, to } = instruction.nameRange;
      links.splice(before, links.length - before, ...links.slice(before).filter(link => link.from !== from || link.to !== to));
      const name = source.slice(from, to);
      const form = functions.find(item => item.kind === "instruction" &&
        (item.name === name || modernName(item.name) === name || values<string>(item.aliases).includes(name)));
      if (form) links.push({ from, to, signature: form.typeSignature,
        functionName: form.name, functionKind: "instruction" });
    }
  }
  return { links, parsed };
}

export function linksFromParsedModern(source: string, parsed: ParsedRange[], types: ExplateType[],
    functions: ExplateFunction[], rootType: string | undefined,
    bindingsAt: (position: number) => Map<string, string>): TemplateLink[] {
  const semantics = new Semantics(source, types, functions, rootType);
  const links: TemplateLink[] = [];
  for (const range of parsed) {
    const before = links.length;
    semantics.link(range.expression, semantics.initial(bindingsAt(range.from)), links);
    if (range.instructionName) {
      const { from, to } = range.instructionName;
      links.splice(before, links.length - before, ...links.slice(before).filter(link => link.from !== from || link.to !== to));
      const name = source.slice(from, to);
      const instruction = functions.find(item => item.kind === "instruction" &&
        (item.name === name || modernName(item.name) === name || values<string>(item.aliases).includes(name)));
      if (instruction) links.push({ from, to, signature: instruction.typeSignature,
        functionName: instruction.name, functionKind: "instruction" });
    }
  }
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
  if (selected.kind === "enum") {
    const prefix = selected.constant === "__plate_cursor__" ? "" : selected.constant;
    const parent = parentOf(expression, selected);
    const owner = parent?.kind === "typed" ? semantics.type(parent.typeName) : undefined;
    const expected = parent?.kind === "typed" && owner
      ? Object.entries(parent.named).find(([, value]) => value === selected)?.[0]
      : undefined;
    const candidateTypes = selected.typeName ? [semantics.type(selected.typeName)]
      : expected ? [semantics.type(semantics.property(owner?.signature, expected)?.typeSignature)]
      : values<ExplateProperty>(owner?.properties).map(property => semantics.type(property.typeSignature));
    const matching = candidateTypes.filter((type): type is ExplateType => Boolean(type?.kind === "enum" &&
      values<ExplateEnumConstant>(type.enumConstants).some(item => item.name?.startsWith(prefix))));
    if (new Set(matching.map(type => type.signature)).size !== 1) return;
    const type = matching[0];
    return { from: position - prefix.length,
      options: values<ExplateEnumConstant>(type.enumConstants).map(item => ({ label: item.name,
        detail: type.signature, type: "property" as const })) };
  }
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
      ...values(functions).filter(item => item.kind === "function" || item.kind === "declaration")
        .map(item => ({ label: item.name, detail: item.exampleSyntax, type: "function" as const })),
      ...[...scope].map(([name, value]) => ({ label: name, detail: value.signature ?? value.path,
        type: "property" as const }))] };
  }
}
