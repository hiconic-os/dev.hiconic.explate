import { parseExpression, parseTemplate, type Expression, type PlateContext, type PlateFunction,
  type PlateReason, type PlateResult, type PlateSegment, type PlateTemplate, type PlateTypeCatalog, type SourceRange } from "./index.js";

type EnumValue = { __plateEnum: true; typeName?: string; constant: string };
type TimeSpan = { __plateTimeSpan: true; value: number; unit: string };
class PlateFailure extends Error { constructor(readonly reason: PlateReason) { super(reason.text); } }
const failure = (type: PlateReason["type"], text: string, range: SourceRange): never => {
  throw new PlateFailure({ type, text, range });
};
const list = (value: readonly PlateFunction[] | undefined) => value ?? [];
const sourceCache = new WeakMap<PlateFunction, { source: string; parsed: PlateResult<Expression> }>();
const bodyOf = (definition: PlateFunction): PlateResult<Expression> => {
  const cached = sourceCache.get(definition);
  if (cached && cached.source === definition.source) return cached.parsed;
  const parsed = parseExpression(definition.source!);
  sourceCache.set(definition, { source: definition.source!, parsed });
  return parsed;
};
const property = (context: PlateContext, value: unknown, name: string, range: SourceRange): unknown => {
  if (value == null) return failure("EvaluationError", `Cannot read '${name}' from null`, range);
  if (context.readProperty) return context.readProperty(value, name);
  return (value as Record<string, unknown>)[name];
};
const enumName = (value: unknown) => (value as EnumValue | undefined)?.__plateEnum ? (value as EnumValue).constant : String(value);

const receiverType = (value: unknown): string | undefined => {
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  if (value instanceof Date) return "date";
  const typed = value as { __plateType?: string; entityType?: () => { getTypeSignature?: () => string } } | null;
  return typed?.__plateType ?? typed?.entityType?.()?.getTypeSignature?.();
};

const matchesType = (expected: string | undefined, value: unknown): boolean => {
  if (!expected || expected === "object") return true;
  const actual = receiverType(value);
  if (actual === expected) return true;
  if (actual === "number") return expected === "integer" ? Number.isInteger(value) :
    ["long", "float", "double", "decimal", "number"].includes(expected);
  if (actual === "date") return expected === "date" || expected === "Date";
  return false;
};

function runFunction(definition: PlateFunction, receiver: unknown, args: unknown[], context: PlateContext,
  locals: Record<string, unknown>, depth: number, range: SourceRange): unknown {
  if (args.length !== definition.parameters.length)
    return failure("TypeError", `${definition.name} expects ${definition.parameters.length} arguments`, range);
  if (definition.receiverType && !matchesType(definition.receiverType, receiver))
    return failure("TypeError", `${definition.name} expects receiver ${definition.receiverType}`, range);
  for (let i = 0; i < args.length; i++)
    if (!matchesType(definition.parameterTypes?.[i], args[i]))
      return failure("TypeError", `Argument '${definition.parameters[i]}' expects ${definition.parameterTypes?.[i]}`, range);
  const values = Object.fromEntries(definition.parameters.map((name, index) => [name, args[index]]));
  const invocation = { receiver, ...values };
  // The body may use the primitive spelling of its own operator without recursing.
  const bodyContext: PlateContext = { ...context, input: invocation, internalDepth: depth + 1,
    functions: definition.operator ? list(context.functions).filter(item => item !== definition) : context.functions };
  if (definition.content && "segments" in definition.content) {
    if (definition.kind !== "instruction")
      return failure("TypeError", "Template content is valid only for instruction bodies", range);
    const evaluated = evaluateTemplate(definition.content, bodyContext, context.outputMode ?? "text");
    if (evaluated.reasons.length) return failure(evaluated.reasons[0].type, evaluated.reasons[0].text, range);
    if (!context.append) return failure("EvaluationError", "Template instruction requires an output sink", range);
    context.append(evaluated.value!);
    return null;
  }
  if (definition.content || definition.source) {
    const parsed: PlateResult<Expression> = definition.content
      ? { value: definition.content as Expression, reasons: [] } : bodyOf(definition);
    if (parsed.reasons.length) return failure("ParseError", parsed.reasons[0].text, range);
    const result = evalNode(parsed.value!, bodyContext, { ...locals, ...values, self: receiver, this: receiver, input: invocation }, depth + 1);
    if (result != null && !matchesType(definition.resultType, result))
      return failure("TypeError", `${definition.name} must return ${definition.resultType}`, range);
    return result;
  }
  if (definition.native) return definition.native(receiver, args, context);
  return failure("TypeError", `Function '${definition.name}' has no implementation`, range);
}

function builtInCall(name: string, receiver: unknown, args: unknown[], context: PlateContext, range: SourceRange): unknown {
  if (name === "emit" && receiver === undefined) {
    if (!context.emit) return failure("EvaluationError", "emit() requires a template output sink", range);
    context.emit(args[0]);
    return null;
  }
  if (name === "format" && receiver instanceof Date) {
    const pattern = args[0];
    if (pattern == null) return new Intl.DateTimeFormat(context.locale ?? "en", { timeZone: context.zone ?? "UTC", dateStyle: "medium" }).format(receiver);
    if (typeof pattern !== "string") return failure("TypeError", "Date format pattern must be a string", range);
    const fields = new Intl.DateTimeFormat("en-GB", { timeZone: context.zone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(receiver);
    const part = (kind: string) => fields.find(item => item.type === kind)?.value ?? "";
    return pattern.replace(/yyyy|MM|dd|HH|mm|ss/g, token => ({ yyyy: part("year"), MM: part("month"), dd: part("day"),
      HH: part("hour"), mm: part("minute"), ss: part("second") } as Record<string, string>)[token]);
  }
  if (name === "size" && receiver != null) return Array.isArray(receiver) || typeof receiver === "string" ? receiver.length
    : receiver instanceof Map || receiver instanceof Set ? receiver.size : failure("TypeError", "size() needs a collection", range);
  return failure("TypeError", `Unknown PlateScript function '${name}'`, range);
}

function spanMilliseconds(span: TimeSpan, range: SourceRange): number {
  const units: Record<string, number> = { millisecond: 1, second: 1000, minute: 60_000, hour: 3_600_000, day: 86_400_000 };
  const size = units[span.unit];
  if (size === undefined) return failure("TypeError", `Unknown TimeUnit constant '${span.unit}'`, range);
  return span.value * size;
}

function shiftedDate(value: unknown, span: TimeSpan, subtract: boolean, context: PlateContext, range: SourceRange): unknown {
  const date = value instanceof Date ? value : (value as { value?: unknown } | null)?.value;
  if (!(date instanceof Date)) return failure("TypeError", "TimeSpan arithmetic requires a date", range);
  const shifted = new Date(date.getTime() + (subtract ? -1 : 1) * spanMilliseconds(span, range));
  if (value instanceof Date) return shifted;
  if (context.projectTemporal) return context.projectTemporal(value, shifted);
  const entityType = (value as { entityType?: () => { create?: () => { value: Date } } }).entityType?.();
  const projected = entityType?.create?.();
  if (projected) { projected.value = shifted; return projected; }
  return failure("TypeError", "Cannot preserve the modeled temporal type; provide projectTemporal", range);
}

function evalNode(node: Expression, context: PlateContext, locals: Record<string, unknown>, depth: number): unknown {
  if (depth > 64) return failure("EvaluationError", "PlateScript call depth exceeded", node.range);
  switch (node.kind) {
    case "block": {
      let value: unknown = null;
      const scoped = { ...locals };
      const bodyContext = { ...context, functions: context.internalRootScript ? context.functions : [...list(context.functions)],
        internalRootScript: false };
      for (const expression of node.expressions) value = evalNode(expression, bodyContext, scoped, depth);
      return value;
    }
    case "declare": {
      const functions = context.functions as PlateFunction[] | undefined;
      if (!functions) return failure("EvaluationError", "Function declarations need a function scope", node.range);
      if (functions.some(item => item.name === node.definition.name && item.receiverType === node.definition.receiverType))
        return failure("TypeError", `Function '${node.definition.name}' is already declared`, node.range);
      functions.push(node.definition);
      return null;
    }
    case "literal": return node.value;
    case "name":
      if (Object.hasOwn(locals, node.name)) return locals[node.name];
      if (node.name === "input") return context.input;
      return failure("TypeError", `Unknown name '${node.name}'`, node.range);
    case "enum": {
      const type = node.typeName ? context.types?.resolve(node.typeName) : undefined;
      if (node.typeName && type?.kind !== "enum") return failure("TypeError", `Unknown enum type '${node.typeName}'`, node.range);
      if (type?.constants && !type.constants.includes(node.constant))
        return failure("TypeError", `Unknown constant '${node.constant}' for ${node.typeName}`, node.range);
      return { __plateEnum: true, typeName: node.typeName, constant: node.constant } satisfies EnumValue;
    }
    case "property": return property(context, evalNode(node.receiver, context, locals, depth), node.name, node.range);
    case "index": {
      const receiver = evalNode(node.receiver, context, locals, depth);
      const index = evalNode(node.index, context, locals, depth);
      const operator = list(context.functions).find(item => item.operator === "[]" && matchesType(item.receiverType, receiver));
      if (operator) return runFunction(operator, receiver, [index], context, locals, depth, node.range);
      if (receiver instanceof Map) return receiver.get(index);
      if (receiver == null) return failure("EvaluationError", "Cannot index null", node.range);
      return (receiver as Record<string, unknown>)[String(index)];
    }
    case "unary": {
      const operand = evalNode(node.operand, context, locals, depth);
      const operator = list(context.functions).find(item => item.operator === node.operator && item.parameters.length === 0
		&& item.receiverType !== undefined && matchesType(item.receiverType, operand));
      if (operator) return runFunction(operator, operand, [], context, locals, depth, node.range);
      return node.operator === "!" ? !operand : node.operator === "+" ? Number(operand) : -Number(operand);
    }
    case "binary": {
      const left = evalNode(node.left, context, locals, depth);
      if (node.operator === "&&") return left && evalNode(node.right, context, locals, depth);
      if (node.operator === "||") return left || evalNode(node.right, context, locals, depth);
      const right = evalNode(node.right, context, locals, depth);
      const operator = list(context.functions).find(item => item.operator === node.operator && item.parameters.length === 1
		&& item.receiverType !== undefined && matchesType(item.receiverType, left));
      if (operator) return runFunction(operator, left, [right], context, locals, depth, node.range);
      if ((right as TimeSpan | null)?.__plateTimeSpan && (node.operator === "+" || node.operator === "-"))
        return shiftedDate(left, right as TimeSpan, node.operator === "-", context, node.range);
      switch (node.operator) {
        case "+": return typeof left === "string" || typeof right === "string" ? String(left) + String(right) : Number(left) + Number(right);
        case "-": return Number(left) - Number(right);
        case "*": return Number(left) * Number(right);
        case "/": return Number(left) / Number(right);
        case "%": return Number(left) % Number(right);
        case "==": return left === right;
        case "!=": return left !== right;
        case "<": return (left as number) < (right as number);
        case "<=": return (left as number) <= (right as number);
        case ">": return (left as number) > (right as number);
        case ">=": return (left as number) >= (right as number);
      }
      return failure("TypeError", `Unknown operator '${node.operator}'`, node.range);
    }
    case "conditional": return evalNode(node.test, context, locals, depth) ? evalNode(node.yes, context, locals, depth)
      : evalNode(node.no, context, locals, depth);
    case "typed": {
      const positional = node.positional.map(item => evalNode(item, context, locals, depth));
      const named = Object.fromEntries(Object.entries(node.named).map(([name, value]) => [name, evalNode(value, context, locals, depth)]));
      if (node.typeName === "TimeSpan") {
        const value = Number(named.value ?? positional[0]); const unitValue = named.unit ?? positional[1];
        if (unitValue == null) return failure("TypeError", "TimeSpan requires a unit, for example ::day", node.range);
        const unit = enumName(unitValue);
        if (!Number.isFinite(value)) return failure("TypeError", "TimeSpan value must be a number", node.range);
        return { __plateTimeSpan: true, value, unit } satisfies TimeSpan;
      }
      const values = { ...named, ...Object.fromEntries(positional.map((value, index) => [String(index), value])) };
      return context.construct?.(node.typeName, values) ?? { __plateType: node.typeName, ...values };
    }
    case "call": {
      const receiver = node.receiver ? evalNode(node.receiver, context, locals, depth) : undefined;
      const args = node.args.map(item => evalNode(item, context, locals, depth));
      const functionDef = list(context.functions).find(item => item.name === node.name &&
        (node.receiver ? item.receiverType !== undefined && matchesType(item.receiverType, receiver) : !item.receiverType));
      if (functionDef) return runFunction(functionDef, receiver, args, context, locals, depth, node.range);
      return builtInCall(node.name, receiver, args, context, node.range);
    }
  }
}

export function evaluateExpression(expression: Expression, context: PlateContext): PlateResult<unknown> {
  try { return { value: evalNode(expression, context, context.values ?? {}, context.internalDepth ?? 0), reasons: [] }; }
  catch (error) {
    if (error instanceof PlateFailure) return { reasons: [error.reason] };
    return { reasons: [{ type: "EvaluationError", text: error instanceof Error ? error.message : String(error), range: expression.range }] };
  }
}

function renderValue(value: unknown): string {
  if (value == null) return "";
  if ((value as EnumValue).__plateEnum) return (value as EnumValue).constant;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && (value as { value?: unknown }).value instanceof Date)
    return ((value as { value: Date }).value).toISOString();
  return String(value);
}
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;",
  '"': "&quot;", "'": "&#39;" } as Record<string, string>)[char]);

/** Segment-level continuation keeps evaluation responsive for long templates. */
export class PlateEvaluationTask {
  private at = 0;
  private output = "";
  private reasons: PlateReason[] = [];
  private functions: PlateFunction[];
  constructor(private readonly template: PlateTemplate, private readonly context: PlateContext,
    private readonly mode: "text" | "html" = "text") { this.functions = [...list(context.functions)]; }
  step(maxSegments = 32): { done: boolean; progress: number; result?: PlateResult<string> } {
    let remaining = Math.max(1, maxSegments);
    while (this.at < this.template.segments.length && remaining-- > 0) {
      const segment = this.template.segments[this.at++];
      if (segment.kind === "text") { this.output += segment.text; continue; }
      const scopedContext = { ...this.context, functions: this.functions, internalRootScript: segment.kind === "silent",
        outputMode: this.mode, append: (value: string) => { this.output += value; }, emit: (item: unknown) => {
        const rendered = renderValue(item);
        this.output += this.mode === "html" ? escapeHtml(rendered) : rendered;
      } };
      const value = evaluateExpression(segment.expression, scopedContext);
      if (value.reasons.length) { this.reasons.push(...value.reasons); continue; }
      if (segment.kind === "output") {
        const rendered = renderValue(value.value);
        this.output += this.mode === "html" ? escapeHtml(rendered) : rendered;
      }
    }
    const done = this.at === this.template.segments.length;
    return { done, progress: done ? 1 : this.at / this.template.segments.length,
      result: done ? this.reasons.length ? { reasons: this.reasons } : { value: this.output, reasons: [] } : undefined };
  }
}

export function evaluateTemplate(template: PlateTemplate | string, context: PlateContext,
  mode: "text" | "html" = "text"): PlateResult<string> {
  const parsed = typeof template === "string" ? parseTemplate(template) : { value: template, reasons: [] } as PlateResult<PlateTemplate>;
  if (parsed.reasons.length) return { reasons: parsed.reasons };
  const task = new PlateEvaluationTask(parsed.value!, context, mode); let state;
  do state = task.step(); while (!state.done);
  return state.result!;
}

/** Evaluate expressions inside DOM text and attributes while preserving the original HTML structure. */
export function evaluateHtmlDom(root: Element, context: PlateContext): PlateResult<Element> {
  const copy = root.cloneNode(true) as Element;
  const reasons: PlateReason[] = [];
  const visit = (node: Node) => {
    if (node.nodeType === 3 && node.textContent?.includes("${")) {
      const value = evaluateTemplate(node.textContent, context);
      if (value.reasons.length) reasons.push(...value.reasons); else node.textContent = value.value!;
    }
    if (node.nodeType === 1) {
      for (const attribute of Array.from((node as Element).attributes)) if (attribute.value.includes("${")) {
        const value = evaluateTemplate(attribute.value, context);
        if (value.reasons.length) reasons.push(...value.reasons); else (node as Element).setAttribute(attribute.name, value.value!);
      }
    }
    for (const child of Array.from(node.childNodes)) visit(child);
  };
  visit(copy);
  return reasons.length ? { reasons } : { value: copy, reasons: [] };
}

/** Runtime-neutral model validation; hiconic.js can supply the catalog from its reflections. */
export function validateExpression(expression: Expression, inputType: string, types: PlateTypeCatalog): PlateReason[] {
  const reasons: PlateReason[] = [];
  const infer = (node: Expression): string | undefined => {
    switch (node.kind) {
      case "declare": return undefined;
      case "block": return node.expressions.map(infer).at(-1);
      case "literal": return node.value instanceof Date ? "date" : typeof node.value;
      case "name": return node.name === "input" ? inputType : undefined;
      case "property": {
        const receiver = infer(node.receiver);
        const type = receiver ? types.resolve(receiver) : undefined;
        const result = type?.properties?.[node.name];
        if (type && !result) reasons.push({ type: "TypeError", text: `Unknown property '${node.name}' on ${receiver}`, range: node.range });
        return result;
      }
      case "enum": {
        const type = node.typeName ? types.resolve(node.typeName) : undefined;
        if (node.typeName && type?.kind !== "enum") reasons.push({ type: "TypeError", text: `Unknown enum ${node.typeName}`, range: node.range });
        else if (type?.constants && !type.constants.includes(node.constant)) reasons.push({ type: "TypeError",
          text: `Unknown constant '${node.constant}' for ${node.typeName}`, range: node.range });
        return node.typeName;
      }
      case "typed": {
        node.positional.forEach(infer); Object.values(node.named).forEach(infer);
        if (node.typeName === "TimeSpan" && node.positional.length < 2 && !node.named.unit)
          reasons.push({ type: "TypeError", text: "TimeSpan requires a unit, for example ::day", range: node.range });
        return node.typeName;
      }
      case "unary": infer(node.operand); return node.operator === "!" ? "boolean" : "number";
      case "binary": { const left = infer(node.left); infer(node.right); return ["+", "-"].includes(node.operator) ? left : "boolean"; }
      case "conditional": infer(node.test); return infer(node.yes) ?? infer(node.no);
      case "index": infer(node.receiver); infer(node.index); return undefined;
      case "call": infer(node.receiver ?? { kind: "literal", value: null, range: node.range }); node.args.forEach(infer); return undefined;
    }
  };
  infer(expression); return reasons;
}
