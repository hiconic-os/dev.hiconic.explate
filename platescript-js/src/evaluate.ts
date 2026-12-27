import { parseForeachInstruction } from "./foreachSyntax.js";
import { parseExpression, parseTemplate, type Expression, type PlateContext, type PlateFunction,
  type PlateReason, type PlateResult, type PlateSegment, type PlateTemplate, type PlateTypeCatalog, type SourceRange } from "./index.js";
import { expandHtmlStructure } from "./html.js";
import { scanTemplateSwitch } from "./templateSwitch.js";

type EnumValue = { __plateEnum: true; typeName?: string; constant: string };
type TimeSpan = { __plateTimeSpan: true; value: number; unit: string };
type SafeText = { __plateSafeText: true; value: string; format: string };
export class PlateFailure extends Error { constructor(readonly reason: PlateReason) { super(reason.text); } }
export class LoopSignal { constructor(readonly kind: "break" | "continue", readonly range: SourceRange) {} }
const failure = (type: PlateReason["type"], text: string, range: SourceRange): never => {
  throw new PlateFailure({ type, text, range });
};
const list = (value: readonly PlateFunction[] | undefined) => value ?? [];
const bindingTypes = new WeakMap<object, Map<string, string | undefined>>();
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

export const matchesType = (expected: string | undefined, value: unknown): boolean => {
  if (!expected || expected === "object") return true;
  if (expected.startsWith("list<") && expected.endsWith(">")) {
    if (value == null || typeof value === "string" || value instanceof Set || value instanceof Map
      || typeof (value as Iterable<unknown>)[Symbol.iterator] !== "function") return false;
    for (const element of value as Iterable<unknown>) if (!matchesType(expected.slice(5, -1), element)) return false;
    return true;
  }
  if (expected.startsWith("set<") && expected.endsWith(">")) {
    if (value == null || typeof value === "string" || typeof (value as Iterable<unknown>)[Symbol.iterator] !== "function") return false;
    for (const element of value as Iterable<unknown>) if (!matchesType(expected.slice(4, -1), element)) return false;
    return true;
  }
  if (expected.startsWith("map<") && expected.endsWith(">")) return value instanceof Map || typeof value === "object" && value != null;
  const actual = receiverType(value);
  if (actual === expected) return true;
  if (actual === "number") return expected === "integer" ? Number.isInteger(value) :
    ["long", "float", "double", "decimal", "number"].includes(expected);
  if (actual === "date") return expected === "date" || expected === "Date";
  return false;
};

export function runFunction(definition: PlateFunction, receiver: unknown, args: unknown[], context: PlateContext,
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
  const bodyContext: PlateContext = { ...context, input: definition.scriptDeclared ? context.input : invocation, internalDepth: depth + 1,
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
    const functionLocals = Object.create(locals) as Record<string, unknown>;
    for (const [name, value] of Object.entries(values)) Object.defineProperty(functionLocals, name,
      { value, writable: false, enumerable: true, configurable: false });
    Object.defineProperty(functionLocals, "this", { value: receiver, writable: false, enumerable: true });
    Object.defineProperty(functionLocals, "self", { value: receiver, writable: false, enumerable: true });
    Object.defineProperty(functionLocals, "input", { value: bodyContext.input, writable: false, enumerable: true });
    const result = evalNode(parsed.value!, bodyContext, functionLocals, depth + 1);
    if (result != null && !matchesType(definition.resultType, result))
      return failure("TypeError", `${definition.name} must return ${definition.resultType}`, range);
    return result;
  }
  if (definition.native) return definition.native(receiver, args, context);
  return failure("TypeError", `Function '${definition.name}' has no implementation`, range);
}

function modulo(left: unknown, right: unknown, range: SourceRange): number {
  if (typeof left !== "number" || typeof right !== "number")
    return failure("TypeError", "Modulo expects two numbers", range);
  if (right === 0) return failure("TypeError", "Division by zero", range);
  return left % right;
}

export function builtInCall(name: string, receiver: unknown, args: unknown[], context: PlateContext, range: SourceRange): unknown {
  if (name === "modulo" && receiver === undefined && args.length === 2)
    return modulo(args[0], args[1], range);
  if (name === "emit" && receiver === undefined) {
    if (!context.emit) return failure("EvaluationError", "emit() requires a template output sink", range);
    context.emit(args[0]);
    return null;
  }
  const date = receiver instanceof Date ? receiver : (receiver as { value?: unknown } | null)?.value;
  if ((name === "plus" || name === "minus") && date instanceof Date && (args[0] as TimeSpan | null)?.__plateTimeSpan)
    return shiftedDate(receiver, args[0] as TimeSpan, name === "minus", context, range);
  if ((name === "plusCalendar" || name === "minusCalendar") && date instanceof Date)
    return calendarShift(receiver, args[0], args[1], name === "minusCalendar", context, range);
  const otherDate = args[0] instanceof Date ? args[0] : (args[0] as { value?: unknown } | null)?.value;
  if (name === "difference" && date instanceof Date && otherDate instanceof Date)
    return { __plateTimeSpan: true, value: date.getTime() - otherDate.getTime(), unit: "milliSecond" } satisfies TimeSpan;
  if (name === "format" && date instanceof Date) {
    const pattern = args[0];
    if (pattern != null && typeof pattern !== "string") return failure("TypeError", "Date format pattern must be a string", range);
    return formatDate(date, receiver, pattern as string | null, context, range, args[1], args[2] ?? args[3]);
  }
  if (name === "size" && receiver != null) return Array.isArray(receiver) || typeof receiver === "string" ? receiver.length
    : receiver instanceof Map || receiver instanceof Set ? receiver.size : failure("TypeError", "size() needs a collection", range);
  if (typeof receiver === "string") {
    if (name === "length" && args.length === 0) return receiver.length;
    if (name === "contains" && args.length === 1 && typeof args[0] === "string") return receiver.includes(args[0]);
    if (["htmlEsc", "xmlEsc", "jsonEsc", "cssEsc", "javaStrEsc", "jsStrEsc", "urlEsc", "noEsc"].includes(name)
      && args.length === 0) return escapeText(name, receiver);
  }
  if (typeof receiver === "number") {
    if (name === "abs" && args.length === 0) return Math.abs(receiver);
    if (name === "format" && args.length <= 2) return formatNumber(receiver, args[0], args[1], context, range);
  }
  if (Array.isArray(receiver)) {
    const index = args[0];
    if (name === "get" && args.length === 1) {
      if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= receiver.length)
        return failure("TypeError", `List index out of bounds: ${index}`, range);
      return receiver[index as number];
    }
    if (name === "contains" && args.length === 1) return receiver.includes(index);
    if (name === "add" && args.length === 1) { receiver.push(index); return receiver; }
    if (name === "insert" && args.length === 2) {
      if (!Number.isInteger(index) || (index as number) < 0 || (index as number) > receiver.length)
        return failure("TypeError", `List index out of bounds: ${index}`, range);
      receiver.splice(index as number, 0, args[1]); return receiver;
    }
    if (name === "remove" && args.length === 1) {
      const at = receiver.indexOf(index); if (at >= 0) receiver.splice(at, 1); return receiver;
    }
    if (name === "set" && args.length === 2) {
      if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= receiver.length)
        return failure("TypeError", `List index out of bounds: ${index}`, range);
      receiver[index as number] = args[1]; return receiver;
    }
    if (name === "removeAt" && args.length === 1) {
      if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= receiver.length)
        return failure("TypeError", `List index out of bounds: ${index}`, range);
      receiver.splice(index as number, 1); return receiver;
    }
  }
  if (receiver instanceof Set) {
    if (name === "contains" && args.length === 1) return receiver.has(args[0]);
    if (name === "add" && args.length === 1) { receiver.add(args[0]); return receiver; }
    if (name === "remove" && args.length === 1) { receiver.delete(args[0]); return receiver; }
  }
  if (receiver instanceof Map) {
    if (name === "get" && args.length === 1) return receiver.get(args[0]);
    if (name === "containsKey" && args.length === 1) return receiver.has(args[0]);
    if (name === "containsValue" && args.length === 1) return [...receiver.values()].includes(args[0]);
    if (name === "put" && args.length === 2) { receiver.set(args[0], args[1]); return receiver; }
    if (name === "remove" && args.length === 1) { receiver.delete(args[0]); return receiver; }
  }
  return failure("TypeError", `Unknown PlateScript function '${name}'`, range);
}

function spanMilliseconds(span: TimeSpan, range: SourceRange): number {
  const units: Record<string, number> = { milliSecond: 1, microSecond: .001, nanoSecond: .000001,
    second: 1000, minute: 60_000, hour: 3_600_000, day: 86_400_000 };
  const size = units[span.unit];
  if (size === undefined) return failure("TypeError", `Unknown TimeUnit constant '${span.unit}'`, range);
  return span.value * size;
}

function combineSpans(left: TimeSpan, right: TimeSpan, subtract: boolean, range: SourceRange): TimeSpan {
  const units = ["day", "hour", "minute", "second", "milliSecond", "microSecond", "nanoSecond"];
  const leftRank = units.indexOf(left.unit), rightRank = units.indexOf(right.unit);
  if (leftRank < 0 || rightRank < 0) return failure("TypeError", "Unsupported TimeSpan unit", range);
  const unit = units[Math.max(leftRank, rightRank)];
  const factor = spanMilliseconds({ __plateTimeSpan: true, value: 1, unit }, range);
  const value = (spanMilliseconds(left, range) + (subtract ? -1 : 1) * spanMilliseconds(right, range)) / factor;
  if (!Number.isFinite(value)) return failure("TypeError", "TimeSpan result cannot be represented", range);
  return { __plateTimeSpan: true, value, unit };
}

function shiftedDate(value: unknown, span: TimeSpan, subtract: boolean, context: PlateContext, range: SourceRange): unknown {
  const date = value instanceof Date ? value : (value as { value?: unknown } | null)?.value;
  if (!(date instanceof Date)) return failure("TypeError", "TimeSpan arithmetic requires a date", range);
  const delta = spanMilliseconds(span, range);
  if (!Number.isInteger(delta)) return failure("TypeError", "TimeSpan cannot be applied to a millisecond-precision Date", range);
  const shifted = new Date(date.getTime() + (subtract ? -1 : 1) * delta);
  if (!Number.isFinite(shifted.getTime())) return failure("TypeError", "Date arithmetic is outside the supported range", range);
  if (value instanceof Date) return shifted;
  if (context.projectTemporal) return context.projectTemporal(value, shifted);
  const entityType = (value as { entityType?: () => { create?: () => { value: Date } } }).entityType?.();
  const projected = entityType?.create?.();
  if (projected) { projected.value = shifted; return projected; }
  return failure("TypeError", "Cannot preserve the modeled temporal type; provide projectTemporal", range);
}

type CalendarParts = { year: number; month: number; day: number; hour: number; minute: number; second: number; millis: number };
function zonedParts(date: Date, zone: string): CalendarParts {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const number = (name: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === name)?.value);
  return { year: number("year"), month: number("month"), day: number("day"), hour: number("hour"),
    minute: number("minute"), second: number("second"), millis: date.getUTCMilliseconds() };
}
const localMillis = (parts: CalendarParts) => Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour,
  parts.minute, parts.second, parts.millis);
function resolveZoned(parts: CalendarParts, zone: string, previousOffset: number): Date {
  const desired = localMillis(parts);
  const offsets = new Set<number>([previousOffset]);
  for (const shift of [-86_400_000, -43_200_000, 0, 43_200_000, 86_400_000]) {
    const probe = new Date(desired + shift);
    offsets.add(localMillis(zonedParts(probe, zone)) - probe.getTime());
  }
  const candidates = [...offsets].map(offset => new Date(desired - offset));
  const exact = candidates.filter(date => localMillis(zonedParts(date, zone)) === desired);
  if (exact.length) return exact.find(date => desired - date.getTime() === previousOffset)
    ?? exact.sort((a, b) => a.getTime() - b.getTime())[0];
  const later = candidates.filter(date => localMillis(zonedParts(date, zone)) > desired)
    .sort((a, b) => localMillis(zonedParts(a, zone)) - localMillis(zonedParts(b, zone)));
  if (later.length) return later[0];
  throw new Error("Calendar shift cannot resolve local time in " + zone);
}
function calendarShift(value: unknown, offsetValue: unknown, explicitZone: unknown, subtract: boolean,
  context: PlateContext, range: SourceRange): unknown {
  const date = value instanceof Date ? value : (value as { value?: unknown } | null)?.value;
  const offset = offsetValue as { value?: unknown; offset?: unknown } | null;
  if (!(date instanceof Date) || !offset || !Number.isInteger(offset.value))
    return failure("TypeError", "Date and an integer DateOffset are required", range);
  const unit = enumName(offset.offset);
  const amount = (subtract ? -1 : 1) * Number(offset.value);
  const zone = typeof explicitZone === "string" && explicitZone ? explicitZone
    : value instanceof Date ? undefined : (value as { zoneId?: string }).zoneId ?? "UTC";
  if (!zone) return failure("TypeError", "Raw Date calendar arithmetic requires an explicit zone", range);
  if (["hour", "minute", "second", "millisecond"].includes(unit)) {
    const factor = { hour: 3_600_000, minute: 60_000, second: 1000, millisecond: 1 }[unit]!;
    const shifted = new Date(date.getTime() + amount * factor);
    return value instanceof Date ? shifted : context.projectTemporal?.(value, shifted)
      ?? { ...(value as Record<string, unknown>), value: shifted };
  }
  if (!["year", "month", "day"].includes(unit)) return failure("TypeError", `Unknown DateOffset unit '${unit}'`, range);
  const parts = zonedParts(date, zone);
  const before = localMillis(parts) - date.getTime();
  const local = new Date(localMillis(parts));
  if (unit === "day") local.setUTCDate(local.getUTCDate() + amount);
  else {
    const targetMonth = (parts.month - 1) + (unit === "year" ? amount * 12 : amount);
    local.setUTCDate(1);
    local.setUTCMonth(targetMonth);
    const lastDay = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
    local.setUTCDate(Math.min(parts.day, lastDay));
  }
  const shifted = resolveZoned({ year: local.getUTCFullYear(), month: local.getUTCMonth() + 1,
    day: local.getUTCDate(), hour: local.getUTCHours(), minute: local.getUTCMinutes(),
    second: local.getUTCSeconds(), millis: local.getUTCMilliseconds() }, zone, before);
  return value instanceof Date ? shifted : context.projectTemporal?.(value, shifted)
    ?? { ...(value as Record<string, unknown>), value: shifted };
}

export function evalNode(node: Expression, context: PlateContext, locals: Record<string, unknown>, depth: number): unknown {
  if (depth > 64) return failure("EvaluationError", "PlateScript call depth exceeded", node.range);
  switch (node.kind) {
    case "block": {
      let value: unknown = null;
      const scoped = Object.create(locals) as Record<string, unknown>;
      const bodyContext = { ...context, functions: context.internalRootScript ? context.functions : [...list(context.functions)],
        internalRootScript: false };
      for (const expression of node.expressions) value = evalNode(expression, bodyContext, scoped, depth);
      return value;
    }
    case "bind": {
      if (node.name === "input" || node.name in locals) return failure("TypeError", `Variable '${node.name}' is already visible`, node.range);
      const value = evalNode(node.value, context, locals, depth);
      if (value != null && !matchesType(node.typeName, value))
        return failure("TypeError", `${node.name} expects ${node.typeName}`, node.range);
      Object.defineProperty(locals, node.name, { value, writable: node.mutable, enumerable: true, configurable: false });
      if (node.typeName) bindingTypes.set(locals, new Map([...(bindingTypes.get(locals) ?? []), [node.name, node.typeName]]));
      return value;
    }
    case "assign": {
      const value = evalNode(node.value, context, locals, depth);
      if (node.target.kind === "name") {
        let owner: object | null = locals;
        while (owner && !Object.hasOwn(owner, node.target.name)) owner = Object.getPrototypeOf(owner);
        if (!owner) return failure("TypeError", `Unknown variable '${node.target.name}'`, node.range);
        const property = Object.getOwnPropertyDescriptor(owner, node.target.name);
        if (!property?.writable) return failure("TypeError", `Cannot assign to constant '${node.target.name}'`, node.range);
        const expected = bindingTypes.get(owner)?.get(node.target.name);
        if (value != null && !matchesType(expected, value)) return failure("TypeError", `${node.target.name} expects ${expected}`, node.range);
        (owner as Record<string, unknown>)[node.target.name] = value;
        return value;
      }
      if (node.target.kind === "property") {
        const receiver = evalNode(node.target.receiver, context, locals, depth);
        if (receiver == null) return failure("EvaluationError", "Cannot assign a property on null", node.range);
        (receiver as Record<string, unknown>)[node.target.name] = value;
        return value;
      }
      if (node.target.kind === "index") {
        const receiver = evalNode(node.target.receiver, context, locals, depth);
        const index = evalNode(node.target.index, context, locals, depth);
        const operator = list(context.functions).find(item => item.operator === "[]=" && matchesType(item.receiverType, receiver));
        if (operator) return runFunction(operator, receiver, [index, value], context, locals, depth, node.range);
        if (Array.isArray(receiver)) {
          if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= receiver.length)
            return failure("TypeError", `List index out of bounds: ${index}`, node.range);
          receiver[index as number] = value;
        } else if (receiver instanceof Map) receiver.set(index, value);
        else if (receiver != null) (receiver as Record<string, unknown>)[String(index)] = value;
        else return failure("EvaluationError", "Cannot assign an index on null", node.range);
        return value;
      }
      return failure("TypeError", "Invalid assignment target", node.range);
    }
    case "ifStatement": {
      const selected = evalNode(node.test, context, locals, depth) ? node.yes : node.no;
      if (selected) evalNode(selected, context, locals, depth);
      return null;
    }
    case "forEach": {
      const source = evalNode(node.source, context, locals, depth);
      if (node.valueName ? !(source instanceof Map) : source instanceof Map)
        return failure("TypeError", node.valueName ? "Map foreach requires a map" : "Map foreach requires key and value bindings", node.range);
      if (source == null || typeof (source as Iterable<unknown>)[Symbol.iterator] !== "function")
        return failure("TypeError", "for requires an iterable collection", node.range);
      for (const item of source as Iterable<unknown>) {
        const scoped = Object.create(locals) as Record<string, unknown>;
        const [key, value] = node.valueName ? item as [unknown, unknown] : [item, undefined];
        Object.defineProperty(scoped, node.name, { value: key, writable: node.mutable, enumerable: true });
        if (node.valueName) Object.defineProperty(scoped, node.valueName, { value, writable: node.mutable, enumerable: true });
        try { evalNode(node.body, context, scoped, depth); }
        catch (signal) { if (signal instanceof LoopSignal) { if (signal.kind === "break") break; else continue; } throw signal; }
      }
      return null;
    }
    case "while": {
      let iterations = 0;
      while (evalNode(node.test, context, locals, depth)) {
        if (++iterations > 100_000) return failure("EvaluationError", "while exceeded the evaluation limit", node.range);
        try { evalNode(node.body, context, locals, depth); }
        catch (signal) { if (signal instanceof LoopSignal) { if (signal.kind === "break") break; else continue; } throw signal; }
      }
      return null;
    }
    case "repeat": {
      const count = evalNode(node.count, context, locals, depth);
      if (!Number.isInteger(count) || (count as number) < 0 || (count as number) > 100_000)
        return failure("TypeError", "repeat requires a non-negative integer within the evaluation limit", node.range);
      for (let index = 0; index < (count as number); index++) {
        const scoped = Object.create(locals) as Record<string, unknown>;
        if (node.indexName) Object.defineProperty(scoped, node.indexName,
          { value: index, writable: false, enumerable: true });
        try { evalNode(node.body, context, scoped, depth); }
        catch (signal) { if (signal instanceof LoopSignal) { if (signal.kind === "break") break; else continue; } throw signal; }
      }
      return null;
    }
    case "switch": {
      const selector = evalNode(node.selector, context, locals, depth);
      const matching = node.choices.find(choice => {
        if (choice.value) return evalNode(choice.value, context, locals, depth) === selector;
        if (!choice.when) return false;
        const condition = evalNode(choice.when, context, locals, depth);
        if (typeof condition !== "boolean") return failure("TypeError", "switch when condition must be boolean", choice.when.range);
        return condition;
      })
        ?? node.choices.find(choice => !choice.value && !choice.when);
      if (matching) evalNode(matching.body, context, locals, depth);
      return null;
    }
    case "break": case "continue": throw new LoopSignal(node.kind, node.range);
    case "array": return node.elements.map(element => evalNode(element, context, locals, depth));
    case "typedCollection": {
      const elements = node.elements.map(element => evalNode(element, context, locals, depth));
      for (const element of elements) if (!matchesType(node.elementType, element))
        return failure("TypeError", `${node.collection} element must be ${node.elementType}`, node.range);
      return node.collection === "set" ? new Set(elements) : elements;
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
      if (node.name in locals) return locals[node.name];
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
      if (Array.isArray(receiver) && (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= receiver.length))
        return failure("TypeError", `List index out of bounds: ${index}`, node.range);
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
        return (left as TimeSpan | null)?.__plateTimeSpan
          ? combineSpans(left as TimeSpan, right as TimeSpan, node.operator === "-", node.range)
          : shiftedDate(left, right as TimeSpan, node.operator === "-", context, node.range);
      const leftDate = left instanceof Date ? left : (left as { value?: unknown } | null)?.value;
      const rightDate = right instanceof Date ? right : (right as { value?: unknown } | null)?.value;
      if (node.operator === "-" && leftDate instanceof Date && rightDate instanceof Date)
        return { __plateTimeSpan: true, value: leftDate.getTime() - rightDate.getTime(), unit: "milliSecond" } satisfies TimeSpan;
      switch (node.operator) {
        case "+": return typeof left === "string" || typeof right === "string" ? String(left) + String(right) : Number(left) + Number(right);
        case "-": return Number(left) - Number(right);
        case "*": return Number(left) * Number(right);
        case "/": return Number(left) / Number(right);
        case "%": return modulo(left, right, node.range);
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
      if (node.typeName === "DateOffset") {
        const value = Number(named.value ?? positional[0]);
        const offset = named.offset ?? positional[1];
        if (!Number.isInteger(value) || offset == null)
          return failure("TypeError", "DateOffset requires an integer value and offset unit", node.range);
        return { __plateType: "com.braintribe.model.time.DateOffset", value, offset };
      }
      const values = { ...named, ...Object.fromEntries(positional.map((value, index) => [String(index), value])) };
      return context.construct?.(node.typeName, values) ?? { __plateType: node.typeName, ...values };
    }
    case "call": {
      if (!node.receiver && node.name === "map") {
        if (node.args.length !== 3 || node.args[1].kind !== "name")
          return failure("TypeError", "map expects an iterable, a variable, and one body expression", node.range);
        const source = evalNode(node.args[0], context, locals, depth);
        if (source == null || typeof source === "string" || typeof (source as Iterable<unknown>)[Symbol.iterator] !== "function")
          return failure("TypeError", "map needs an iterable list or set", node.args[0].range);
        const result: unknown[] = [];
        for (const item of source as Iterable<unknown>) {
          const scoped = Object.create(locals) as Record<string, unknown>;
          Object.defineProperty(scoped, node.args[1].name, { value: item, writable: false, enumerable: true });
          result.push(evalNode(node.args[2], context, scoped, depth));
        }
        return result;
      }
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
    if (error instanceof LoopSignal) return { reasons: [{ type: "TypeError", text: `${error.kind} requires a loop`, range: error.range }] };
    if (error instanceof PlateFailure) return { reasons: [error.reason] };
    return { reasons: [{ type: "EvaluationError", text: error instanceof Error ? error.message : String(error), range: expression.range }] };
  }
}

function formatNumber(value: number, patternValue: unknown, localeValue: unknown, context: PlateContext, range: SourceRange): string {
  if (patternValue != null && typeof patternValue !== "string") return failure("TypeError", "Number format pattern must be a string", range);
  const pattern = (patternValue as string | undefined) || context.numberPattern;
  if (pattern && !/^#?[,\d#]*0(?:\.[#0]+)?$/.test(pattern))
    return failure("TypeError", `Unsupported number format pattern '${pattern}' in browser evaluation`, range);
  const fraction = pattern?.split(".")[1];
  return new Intl.NumberFormat(typeof localeValue === "string" ? localeValue.replace("_", "-") : context.locale?.replace("_", "-") ?? "en",
    { minimumFractionDigits: (fraction?.match(/0/g) ?? []).length,
      maximumFractionDigits: fraction?.length ?? 3, useGrouping: pattern ? pattern.includes(",") : true }).format(value);
}

function formatDate(value: Date, original: unknown, requested: string | null | undefined, context: PlateContext,
  range: SourceRange, localeValue?: unknown, zoneValue?: unknown): string {
  const temporal = original !== value && typeof original === "object" && original !== null;
  const typeName = temporal ? (original as { __plateType?: string }).__plateType?.split(".").at(-1) : undefined;
  const kind = typeName?.endsWith("DateTime") ? "DateTime" : typeName?.endsWith("Date") ? "Date"
    : typeName?.endsWith("Time") ? "Time" : undefined;
  const zone = typeof zoneValue === "string" && zoneValue ? zoneValue
    : temporal ? (original as { zoneId?: string }).zoneId ?? "UTC" : context.zone ?? "UTC";
  const locale = typeof localeValue === "string" && localeValue ? localeValue.replace("_", "-")
    : context.locale?.replace("_", "-") ?? "en";
  const pattern = requested || (kind === "Date" ? context.temporalDatePattern
    : kind === "Time" ? context.temporalTimePattern : kind === "DateTime" ? context.temporalDateTimePattern
      : context.datePattern ?? "yyyy-MM-dd");
  if (!pattern) {
    const options: Intl.DateTimeFormatOptions = { timeZone: zone };
    if (kind === "DateTime") { options.dateStyle = "medium"; options.timeStyle = "medium"; }
    else if (kind === "Time") options.timeStyle = "medium";
    else options.dateStyle = "medium";
    return new Intl.DateTimeFormat(locale, options).format(value);
  }
  const parts = new Intl.DateTimeFormat(locale, { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(value);
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === name)?.value ?? "";
  const month = Number(part("month")), day = Number(part("day")), hour = Number(part("hour"));
  const monthName = (width: "short" | "long") => new Intl.DateTimeFormat(locale, { timeZone: zone, month: width }).format(value);
  const weekday = () => new Intl.DateTimeFormat(locale, { timeZone: zone, weekday: "short" }).format(value);
  const tokens: Record<string, string> = {
    yyyy: part("year"), yy: part("year").slice(-2), MMMM: monthName("long"), MMM: monthName("short"),
    MM: part("month"), M: String(month), dd: part("day"), d: String(day),
    HH: part("hour"), H: String(hour), hh: String(hour % 12 || 12).padStart(2, "0"), h: String(hour % 12 || 12),
    mm: part("minute"), m: String(Number(part("minute"))), ss: part("second"), s: String(Number(part("second"))),
    SSS: String(value.getUTCMilliseconds()).padStart(3, "0"), E: weekday(), a: hour < 12 ? "AM" : "PM"
  };
  let result = "", quoted = false;
  for (let i = 0; i < pattern.length;) {
    if (pattern[i] === "'") {
      if (pattern[i + 1] === "'") { result += "'"; i += 2; }
      else { quoted = !quoted; i++; }
      continue;
    }
    if (quoted || !/[A-Za-z]/.test(pattern[i])) { result += pattern[i++]; continue; }
    const token = Object.keys(tokens).sort((a, b) => b.length - a.length).find(item => pattern.startsWith(item, i));
    if (!token) return failure("TypeError", `Unsupported date format token at '${pattern.slice(i)}'`, range);
    result += tokens[token]; i += token.length;
  }
  if (quoted) return failure("TypeError", "Unclosed date format literal", range);
  return result;
}

function renderValue(value: unknown, context: PlateContext): string {
  if (value == null) return "";
  if ((value as SafeText).__plateSafeText) return (value as SafeText).value;
  if ((value as EnumValue).__plateEnum) return (value as EnumValue).constant;
  if (value instanceof Date) return formatDate(value, value, null, context, { from: 0, to: 0 });
  if (typeof value === "number") return formatNumber(value, null, null, context, { from: 0, to: 0 });
  if (typeof value === "object" && (value as { value?: unknown }).value instanceof Date) {
    const temporal = value as { value: Date; __plateType?: string };
    const kind = temporal.__plateType?.split(".").at(-1);
    if (kind && /^(Local)?(Date|Time|DateTime)$/.test(kind))
      return formatDate(temporal.value, temporal, null, context, { from: 0, to: 0 });
    return formatDate(temporal.value, value, null, context, { from: 0, to: 0 });
  }
  if (typeof value === "object") throw new Error("Browser evaluation has no output conversion for this modeled value; use server evaluation");
  return String(value);
}
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;",
  '"': "&quot;", "'": "&#39;" } as Record<string, string>)[char]);
export const escapedOutput = (value: unknown, context: PlateContext, mode: "text" | "html") => {
  const text = renderValue(value, context);
  return mode === "html" && !(value as SafeText | null)?.__plateSafeText ? escapeHtml(text) : text;
};
const unicodeEscape = (char: string) => "\\u" + char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
function escapeText(name: string, value: string): SafeText {
  const escaped = (() => {
    if (name === "noEsc") return value;
    if (name === "htmlEsc" || name === "xmlEsc") return Array.from(value, char => {
      const cp = char.codePointAt(0)!;
      if (char === "'") return name === "xmlEsc" ? "&apos;" : "&#39;";
      if (char === "&") return "&amp;";
      if (char === "<") return "&lt;";
      if (char === ">") return "&gt;";
      if (char === '"') return "&quot;";
      return cp === 9 || cp === 10 || cp === 13 || cp >= 32 && cp <= 0xd7ff
        || cp >= 0xe000 && cp <= 0xfffd || cp >= 0x10000 && cp <= 0x10ffff ? char : "\ufffd";
    }).join("");
    if (name === "cssEsc") return Array.from(value, char => /^[A-Za-z0-9_-]$/.test(char) ? char
      : `\\${char.codePointAt(0)!.toString(16).toUpperCase()} `).join("");
    if (name === "urlEsc") return encodeURIComponent(value).replace(/[!'()*]/g, char =>
      "%" + char.charCodeAt(0).toString(16).toUpperCase());
    let result = "";
    for (const char of value) {
      if (char === '"') result += '\\"';
      else if (char === "\\") result += "\\\\";
      else if (name !== "jsonEsc" && char === "'") result += "\\'";
      else if (char === "\b") result += "\\b";
      else if (char === "\f") result += "\\f";
      else if (char === "\n") result += "\\n";
      else if (char === "\r") result += "\\r";
      else if (char === "\t") result += "\\t";
      else if (char.charCodeAt(0) < 32 || char === "\u2028" || char === "\u2029"
        || name === "jsStrEsc" && ["<", ">", "&"].includes(char)) result += unicodeEscape(char);
      else result += char;
    }
    return result;
  })();
  return { __plateSafeText: true, value: escaped, format: name };
}

/** Execute template instructions over the same segments used by the text parser. */
function evaluateStructured(segments: PlateSegment[], context: PlateContext, mode: "text" | "html"): PlateResult<string> {
  const functions = [...list(context.functions)];
  const reasons: PlateReason[] = [];
  let output = "";
  const render = (value: unknown, scoped: PlateContext) => {
    output += escapedOutput(value, scoped, mode);
  };
  const execute = (from: number, to: number, values: Record<string, unknown>, depth: number): void => {
    if (depth > 64) { reasons.push({ type: "EvaluationError", text: "Template instruction nesting limit exceeded", range: segments[from]?.range ?? { from: 0, to: 0 } }); return; }
    for (let i = from; i < to && !reasons.length; i++) {
      const segment = segments[i];
      if (segment.kind === "text") { output += segment.text; continue; }
      const scoped: PlateContext = { ...context, values, functions, outputMode: mode,
        internalRootScript: segment.kind === "silent", append: text => { output += text; }, emit: value => render(value, scoped) };
      if (segment.kind !== "instruction") {
        const evaluated = evaluateExpression(segment.expression, scoped);
        if (evaluated.reasons.length) reasons.push(...evaluated.reasons);
        else if (segment.kind === "output") render(evaluated.value, scoped);
        continue;
      }
      const source = segment.source;
      if (source === "break()" || source === "continue()")
        throw new LoopSignal(source.slice(0, -2) as "break" | "continue", segment.range);
      const switchPlan = scanTemplateSwitch(segments, i, to);
      if (switchPlan) {
        if (switchPlan.reasons.length) { reasons.push(...switchPlan.reasons); return; }
        const plan = switchPlan.value!;
        const read = (expression: string, from: number): unknown => {
          const parsed = parseExpression(expression, from);
          if (parsed.reasons.length) { reasons.push(...parsed.reasons); return; }
          const result = evaluateExpression(parsed.value!, scoped);
          if (result.reasons.length) reasons.push(...result.reasons);
          return result.value;
        };
        const selector = read(plan.selector, plan.selectorFrom);
        if (reasons.length) return;
        let selected = plan.clauses.find(clause => clause.kind === "default");
        for (const clause of plan.clauses) {
          if (clause.kind === "default") continue;
          const candidate = read(clause.expression!, clause.expressionFrom!);
          if (reasons.length) return;
          if (clause.kind === "when" && typeof candidate !== "boolean") {
            reasons.push({ type: "TypeError", text: "switch when condition must be boolean", range: segments[clause.from - 1].range });
            return;
          }
          if (clause.kind === "when" ? candidate : candidate === selector) { selected = clause; break; }
        }
        if (selected) execute(selected.from, selected.to, Object.create(values) as Record<string, unknown>, depth + 1);
        i = plan.end;
        continue;
      }
      const loop = parseForeachInstruction(source);
      const conditional = /^if\s*\(([\s\S]*)\)$/.exec(source);
      const repeat = /^repeat\s*\(\s*([\s\S]*?)\s*(?:,\s*([A-Za-z_]\w*)\s*)?\)$/.exec(source);
      const whileLoop = /^while\s*\(([\s\S]*)\)$/.exec(source);
      if (loop || conditional || repeat || whileLoop) {
        let nesting = 0, branch = -1, end = -1;
        for (let j = i + 1; j < to; j++) {
          const next = segments[j]; if (next.kind !== "instruction") continue;
          if (/^(?:foreach|if|repeat|while|switch|forEachEntry)\s*\(/.test(next.source)) nesting++;
          else if (next.source === "end") { if (nesting === 0) { end = j; break; } nesting--; }
          else if (nesting === 0 && (next.source === "else" || next.source === "empty")) branch = j;
        }
        if (end < 0) { reasons.push({ type: "ParseError", text: `Missing %(end) for ${source.split("(")[0]}`, range: segment.range }); return; }
        const valueSource = loop ? loop.collection : conditional ? conditional[1] : repeat ? repeat[1] : whileLoop![1];
        const parsed = parseExpression(valueSource, segment.range.from + 2 + source.indexOf(valueSource));
        if (parsed.reasons.length) { reasons.push(...parsed.reasons); return; }
        const evaluateValue = () => {
          const evaluated = evaluateExpression(parsed.value!, scoped);
          if (evaluated.reasons.length) reasons.push(...evaluated.reasons);
          return evaluated.value;
        };
        const initial = evaluateValue();
        if (reasons.length) return;
        if (loop) {
          const collection = initial;
          if (loop.valueName ? !(collection instanceof Map) : collection instanceof Map) {
            reasons.push({ type: "TypeError", text: loop.valueName ? "Map foreach requires a map" : "Map foreach requires key and value bindings", range: segment.range }); return;
          }
          if (collection == null || typeof collection === "string" || typeof (collection as Iterable<unknown>)[Symbol.iterator] !== "function") {
            reasons.push({ type: "TypeError", text: "foreach requires an iterable collection", range: segment.range }); return;
          }
          let count = 0;
          for (const item of collection as Iterable<unknown>) {
            if (++count > 100_000) { reasons.push({ type: "EvaluationError", text: "foreach exceeded the iteration limit", range: segment.range }); break; }
            const nested = Object.create(values) as Record<string, unknown>;
            const [key, value] = loop.valueName ? item as [unknown, unknown] : [item, undefined];
            Object.defineProperty(nested, loop.name, { value: key, writable: false, enumerable: true });
            if (loop.valueName) Object.defineProperty(nested, loop.valueName, { value, writable: false, enumerable: true });
            try { execute(i + 1, branch < 0 ? end : branch, nested, depth + 1); }
            catch (signal) {
              if (!(signal instanceof LoopSignal)) throw signal;
              if (signal.kind === "break") break;
              continue;
            }
            if (reasons.length) break;
          }
          if (count === 0 && branch >= 0) execute(branch + 1, end, Object.create(values) as Record<string, unknown>, depth + 1);
        } else if (repeat) {
          if (!Number.isInteger(initial) || (initial as number) < 0 || (initial as number) > 100_000) {
            reasons.push({ type: "TypeError", text: "repeat requires a nonnegative integer count", range: segment.range }); return;
          }
          for (let index = 0; index < (initial as number) && !reasons.length; index++) {
            const nested = Object.create(values) as Record<string, unknown>;
            if (repeat[2]) Object.defineProperty(nested, repeat[2], { value: index, writable: false, enumerable: true });
            try { execute(i + 1, end, nested, depth + 1); }
            catch (signal) {
              if (!(signal instanceof LoopSignal)) throw signal;
              if (signal.kind === "break") break;
              continue;
            }
          }
        } else if (whileLoop) {
          let iterations = 0;
          while ((iterations === 0 ? initial : evaluateValue()) && !reasons.length) {
            if (++iterations > 100_000) { reasons.push({ type: "EvaluationError", text: "while exceeded the iteration limit", range: segment.range }); break; }
            try { execute(i + 1, end, Object.create(values) as Record<string, unknown>, depth + 1); }
            catch (signal) {
              if (!(signal instanceof LoopSignal)) throw signal;
              if (signal.kind === "break") break;
              continue;
            }
          }
        } else if (initial) execute(i + 1, branch < 0 ? end : branch, Object.create(values) as Record<string, unknown>, depth + 1);
        else if (branch >= 0) execute(branch + 1, end, Object.create(values) as Record<string, unknown>, depth + 1);
        i = end;
        continue;
      }
      if (source === "end" || source === "else" || source === "empty" || source === "default" ||
          /^(?:case|when)\s*\(/.test(source)) {
        reasons.push({ type: "ParseError", text: `Unmatched %(${source})`, range: segment.range }); return;
      }
      const parsed = parseExpression(source, segment.range.from + 2);
      if (parsed.reasons.length) { reasons.push(...parsed.reasons); return; }
      const evaluated = evaluateExpression(parsed.value!, scoped);
      if (evaluated.reasons.length) reasons.push(...evaluated.reasons);
    }
  };
  try { execute(0, segments.length, context.values ?? {}, 0); }
  catch (signal) {
    if (!(signal instanceof LoopSignal)) throw signal;
    reasons.push({ type: "TypeError", text: `${signal.kind} requires a loop`, range: signal.range });
  }
  return reasons.length ? { reasons } : { value: output, reasons: [] };
}

/** Segment-level continuation keeps evaluation responsive for long templates. */
export class PlateEvaluationTask {
  private at = 0;
  private output = "";
  private reasons: PlateReason[] = [];
  private functions: PlateFunction[];
  constructor(private readonly template: PlateTemplate, private readonly context: PlateContext,
    private readonly mode: "text" | "html" = "text") { this.functions = [...list(context.functions)]; }
  step(maxSegments = 32): { done: boolean; progress: number; result?: PlateResult<string> } {
    if (this.template.segments.some(segment => segment.kind === "instruction")) {
      const result = evaluateStructured(this.template.segments, { ...this.context, functions: this.functions }, this.mode);
      this.at = this.template.segments.length;
      return { done: true, progress: 1, result };
    }
    let remaining = Math.max(1, maxSegments);
    while (this.at < this.template.segments.length && remaining-- > 0) {
      const segment = this.template.segments[this.at++];
      if (segment.kind === "text") { this.output += segment.text; continue; }
      const scopedContext = { ...this.context, functions: this.functions, internalRootScript: segment.kind === "silent",
        outputMode: this.mode, append: (value: string) => { this.output += value; }, emit: (item: unknown) => {
        this.output += escapedOutput(item, scopedContext, this.mode);
      } };
      if (segment.kind === "instruction") continue;
      const value = evaluateExpression(segment.expression, scopedContext);
      if (value.reasons.length) { this.reasons.push(...value.reasons); continue; }
      if (segment.kind === "output") {
        this.output += escapedOutput(value.value, scopedContext, this.mode);
      }
    }
    const done = this.at === this.template.segments.length;
    return { done, progress: done ? 1 : this.at / this.template.segments.length,
      result: done ? this.reasons.length ? { reasons: this.reasons } : { value: this.output, reasons: [] } : undefined };
  }
}

export function evaluateTemplate(template: PlateTemplate | string, context: PlateContext,
  mode: "text" | "html" = "text"): PlateResult<string> {
  const parsed = typeof template === "string" ? parseTemplate(mode === "html" ? expandHtmlStructure(template) : template)
    : { value: template, reasons: [] } as PlateResult<PlateTemplate>;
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
function typeArguments(signature: string): string[] {
  const body = signature.slice(signature.indexOf("<") + 1, -1);
  const result: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "<") depth++;
    else if (body[i] === ">") depth--;
    else if (body[i] === "," && depth === 0) { result.push(body.slice(start, i).trim()); start = i + 1; }
  }
  result.push(body.slice(start).trim());
  return result;
}

export function validateExpression(expression: Expression, inputType: string, types: PlateTypeCatalog): PlateReason[] {
  const reasons: PlateReason[] = [];
  const infer = (node: Expression, scope: Record<string, string | undefined> = { input: inputType }): string | undefined => {
    switch (node.kind) {
      case "declare": {
        const body = node.definition.content ?? (node.definition.source ? bodyOf(node.definition).value : undefined);
        if (body && "kind" in body) {
          const parameters = Object.fromEntries(node.definition.parameters.map((name, index) =>
            [name, node.definition.parameterTypes?.[index]]));
          infer(body, { ...scope, ...parameters, this: node.definition.receiverType });
        }
        return undefined;
      }
      case "block": {
        const nested = { ...scope };
        let last: string | undefined;
        for (const expression of node.expressions) last = infer(expression, nested);
        return last;
      }
      case "bind": {
        const actual = infer(node.value, scope);
        scope[node.name] = node.typeName ?? actual;
        return scope[node.name];
      }
      case "assign": infer(node.target, scope); return infer(node.value, scope);
      case "ifStatement": infer(node.test, scope); infer(node.yes, scope); if (node.no) infer(node.no, scope); return undefined;
      case "forEach": {
        const source = infer(node.source, scope);
        const map = source?.startsWith("map<") ? typeArguments(source) : undefined;
        const element = /^(?:list|set)<(.+)>$/.exec(source ?? "")?.[1];
        if (node.valueName ? !map || map.length !== 2 : Boolean(map))
          reasons.push({ type: "TypeError", text: node.valueName ? "Two foreach bindings require a map" : "Map foreach requires key and value bindings", range: node.range });
        infer(node.body, { ...scope, [node.name]: node.valueName ? map?.[0] : element,
          ...(node.valueName ? { [node.valueName]: map?.[1] } : {}) });
        return undefined;
      }
      case "while": infer(node.test, scope); infer(node.body, scope); return undefined;
      case "repeat": infer(node.count, scope); infer(node.body,
        node.indexName ? { ...scope, [node.indexName]: "integer" } : scope); return undefined;
      case "switch": infer(node.selector, scope); for (const choice of node.choices) {
        if (choice.value) infer(choice.value, scope);
        if (choice.when) infer(choice.when, scope);
        infer(choice.body, scope);
      } return undefined;
      case "break": case "continue": return undefined;
      case "array": node.elements.forEach(element => infer(element, scope)); return "list";
      case "typedCollection": node.elements.forEach(element => infer(element, scope)); return `${node.collection}<${node.elementType}>`;
      case "literal": return node.value instanceof Date ? "date" : typeof node.value;
      case "name": return scope[node.name];
      case "property": {
        const receiver = infer(node.receiver, scope);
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
        node.positional.forEach(value => infer(value, scope)); Object.values(node.named).forEach(value => infer(value, scope));
        if (node.typeName === "TimeSpan" && node.positional.length < 2 && !node.named.unit)
          reasons.push({ type: "TypeError", text: "TimeSpan requires a unit, for example ::day", range: node.range });
        return node.typeName;
      }
      case "unary": infer(node.operand, scope); return node.operator === "!" ? "boolean" : "number";
      case "binary": { const left = infer(node.left, scope); infer(node.right, scope); return ["+", "-"].includes(node.operator) ? left : "boolean"; }
      case "conditional": infer(node.test, scope); return infer(node.yes, scope) ?? infer(node.no, scope);
      case "index": infer(node.receiver, scope); infer(node.index, scope); return undefined;
      case "call": {
        if (!node.receiver && node.name === "map") {
          if (node.args.length !== 3 || node.args[1].kind !== "name") {
            reasons.push({ type: "TypeError", text: "map expects an iterable, a variable, and one body expression", range: node.range });
            return undefined;
          }
          const source = infer(node.args[0], scope);
          const element = /^(?:list|set)<(.+)>$/.exec(source ?? "")?.[1];
          if (source && !element) reasons.push({ type: "TypeError", text: "map needs a typed list or set", range: node.args[0].range });
          const result = infer(node.args[2], { ...scope, [node.args[1].name]: element });
          return `list<${result ?? "object"}>`;
        }
        infer(node.receiver ?? { kind: "literal", value: null, range: node.range }, scope);
        node.args.forEach(arg => infer(arg, scope)); return undefined;
      }
    }
  };
  infer(expression); return reasons;
}
