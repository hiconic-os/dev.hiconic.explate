import { parseForeachInstruction } from "./foreachSyntax.js";
import { parseExpression, parseTemplate, type Expression, type PlateContext, type PlateReason, type PlateResult,
  type PlateTemplate, type SourceRange } from "./index.js";
import { evalNode, escapedOutput, LoopSignal, matchesType, PlateFailure } from "./evaluate.js";
import { expandHtmlStructure } from "./html.js";
import { scanTemplateSwitch } from "./templateSwitch.js";

type Locals = Record<string, unknown>;
type Frame = { node: Expression; locals: Locals; stage: number; values: unknown[]; children?: Expression[];
  scope?: Locals; items?: unknown[]; cursor?: number; selected?: Expression; results?: unknown[] };
const literal = (value: unknown, range: SourceRange): Expression => ({ kind: "literal", value, range });
const reason = (error: unknown, range: SourceRange): PlateReason => error instanceof PlateFailure ? error.reason
  : error instanceof LoopSignal ? { type: "TypeError", text: `${error.kind} requires a loop`, range: error.range }
    : { type: "EvaluationError", text: error instanceof Error ? error.message : String(error), range };

/** Frames are data owned by the task, so awaiting a resource does not replay earlier expressions or effects. */
export class PlateExpressionContinuation {
  readonly frames: Frame[];
  private result: unknown;
  constructor(expression: Expression, private readonly context: PlateContext, locals: Locals = context.values ?? {}) {
    this.frames = [{ node: expression, locals, stage: 0, values: [] }];
  }
  private complete(value: unknown): void {
    this.frames.pop();
    if (this.frames.length) this.frames[this.frames.length - 1].values.push(value);
    else this.result = value;
  }
  async run(): Promise<PlateResult<unknown>> {
    try {
      while (this.frames.length) {
        const frame = this.frames[this.frames.length - 1];
        const node = frame.node;
        try {
        if (this.frames.length > 128) throw new PlateFailure({ type: "EvaluationError", text: "PlateScript call depth exceeded", range: node.range });
        if (frame.stage === 0 && !containsResourceEffect(node)) {
          this.complete(evalNode(node, this.context, frame.locals, 0));
          continue;
        }
        if (node.kind === "block") {
          if (frame.stage === 0) { frame.scope = Object.create(frame.locals) as Locals; frame.stage = 1; }
          if (frame.stage <= node.expressions.length) {
            this.frames.push({ node: node.expressions[frame.stage++ - 1], locals: frame.scope!, stage: 0, values: [] });
          } else this.complete(frame.values.at(-1) ?? null);
          continue;
        }
        if (node.kind === "conditional" || node.kind === "ifStatement") {
          if (frame.stage === 0) { frame.stage = 1; this.frames.push({ node: node.test, locals: frame.locals, stage: 0, values: [] }); }
          else if (frame.stage === 1) {
            frame.selected = frame.values[0] ? node.yes : node.no;
            frame.stage = 2;
            if (frame.selected) this.frames.push({ node: frame.selected, locals: frame.locals, stage: 0, values: [] });
          } else this.complete(node.kind === "ifStatement" ? null : frame.values[1]);
          continue;
        }
        if (node.kind === "forEach") {
          if (frame.stage === 0) { frame.stage = 1; this.frames.push({ node: node.source, locals: frame.locals, stage: 0, values: [] }); }
          else if (frame.stage === 1) {
            const source = frame.values[0];
            if (node.valueName ? !(source instanceof Map) : source instanceof Map)
              throw new PlateFailure({ type: "TypeError", text: node.valueName ? "Map foreach requires a map" : "Map foreach requires key and value bindings", range: node.range });
            if (source == null || typeof (source as Iterable<unknown>)[Symbol.iterator] !== "function")
              throw new PlateFailure({ type: "TypeError", text: "for requires an iterable collection", range: node.range });
            frame.items = Array.from(source as Iterable<unknown>); frame.cursor = 0; frame.stage = 2;
          } else if (frame.cursor! < frame.items!.length) {
            if (frame.values.length > 1) frame.values.length = 1;
            if (frame.cursor! >= 100_000) throw new PlateFailure({ type: "EvaluationError", text: "for exceeded the iteration limit", range: node.range });
            const scope = Object.create(frame.locals) as Locals;
            const item = frame.items![frame.cursor!++];
            const [key, value] = node.valueName ? item as [unknown, unknown] : [item, undefined];
            Object.defineProperty(scope, node.name, { value: key, writable: node.mutable, enumerable: true });
            if (node.valueName) Object.defineProperty(scope, node.valueName, { value, writable: node.mutable, enumerable: true });
            this.frames.push({ node: node.body, locals: scope, stage: 0, values: [] });
          } else this.complete(null);
          continue;
        }
        if (node.kind === "while") {
          if (frame.stage === 0 || frame.stage === 2) {
            if (frame.stage === 2) frame.values.length = 0;
            if ((frame.cursor ?? 0) > 100_000) throw new PlateFailure({ type: "EvaluationError", text: "while exceeded the evaluation limit", range: node.range });
            frame.stage = 1; this.frames.push({ node: node.test, locals: frame.locals, stage: 0, values: [] });
          } else if (!frame.values.pop()) this.complete(null);
          else { frame.stage = 2; frame.cursor = (frame.cursor ?? 0) + 1;
            this.frames.push({ node: node.body, locals: frame.locals, stage: 0, values: [] }); }
          continue;
        }
        if (node.kind === "repeat") {
          if (frame.stage === 0) { frame.stage = 1; this.frames.push({ node: node.count, locals: frame.locals, stage: 0, values: [] }); }
          else if (frame.stage === 1) {
            const count = frame.values[0];
            if (!Number.isInteger(count) || (count as number) < 0 || (count as number) > 100_000)
              throw new PlateFailure({ type: "TypeError", text: "repeat requires a non-negative integer within the evaluation limit", range: node.range });
            frame.cursor = 0; frame.stage = 2;
          } else if (frame.cursor! < (frame.values[0] as number)) {
            if (frame.values.length > 1) frame.values.length = 1;
            const scope = Object.create(frame.locals) as Locals;
            if (node.indexName) Object.defineProperty(scope, node.indexName,
              { value: frame.cursor, writable: false, enumerable: true });
            frame.cursor!++; this.frames.push({ node: node.body, locals: scope, stage: 0, values: [] });
          } else this.complete(null);
          continue;
        }
        if (node.kind === "switch") {
          if (frame.stage === 0) { frame.stage = 1; frame.cursor = 0;
            this.frames.push({ node: node.selector, locals: frame.locals, stage: 0, values: [] }); }
          else if (frame.stage === 1) {
            if (frame.cursor! >= node.choices.length) {
              if (!frame.selected) this.complete(null);
              else { frame.stage = 3; this.frames.push({ node: frame.selected, locals: frame.locals, stage: 0, values: [] }); }
            } else {
              const choice = node.choices[frame.cursor!];
              if (!choice.value && !choice.when) { frame.selected = choice.body; frame.cursor!++; }
              else { frame.stage = 2; this.frames.push({ node: (choice.value ?? choice.when)!, locals: frame.locals, stage: 0, values: [] }); }
            }
          } else if (frame.stage === 2) {
            const candidate = frame.values.pop();
            if (node.choices[frame.cursor!].when && typeof candidate !== "boolean")
              throw new PlateFailure({ type: "TypeError", text: "switch when condition must be boolean",
                range: node.choices[frame.cursor!].when!.range });
            if (node.choices[frame.cursor!].when ? candidate === true : candidate === frame.values[0]) { frame.stage = 3;
              this.frames.push({ node: node.choices[frame.cursor!].body, locals: frame.locals, stage: 0, values: [] }); }
            else { frame.cursor!++; frame.stage = 1; }
          } else this.complete(null);
          continue;
        }
        if (node.kind === "call" && !node.receiver && node.name === "map") {
          if (node.args.length !== 3 || node.args[1].kind !== "name")
            throw new PlateFailure({ type: "TypeError", text: "map expects an iterable, a variable, and one body expression", range: node.range });
          if (frame.stage === 0) { frame.stage = 1; this.frames.push({ node: node.args[0], locals: frame.locals, stage: 0, values: [] }); }
          else if (frame.stage === 1) {
            const source = frame.values[0];
            if (source == null || typeof source === "string" || typeof (source as Iterable<unknown>)[Symbol.iterator] !== "function")
              throw new PlateFailure({ type: "TypeError", text: "map needs an iterable list or set", range: node.range });
            frame.items = Array.from(source as Iterable<unknown>); frame.cursor = 0; frame.results = []; frame.stage = 2;
          } else if (frame.cursor! < frame.items!.length) {
            if (frame.values.length > 1) frame.results!.push(frame.values.pop());
            const scope = Object.create(frame.locals) as Locals;
            Object.defineProperty(scope, node.args[1].name, { value: frame.items![frame.cursor!++], writable: false, enumerable: true });
            this.frames.push({ node: node.args[2], locals: scope, stage: 0, values: [] });
          } else {
            if (frame.values.length > 1) frame.results!.push(frame.values.pop());
            this.complete(frame.results);
          }
          continue;
        }
        if (node.kind === "binary" && (node.operator === "&&" || node.operator === "||")) {
          if (frame.stage === 0) { frame.stage = 1; this.frames.push({ node: node.left, locals: frame.locals, stage: 0, values: [] }); }
          else if (frame.stage === 1) {
            if (node.operator === "&&" && !frame.values[0] || node.operator === "||" && frame.values[0])
              this.complete(frame.values[0]);
            else { frame.stage = 2; this.frames.push({ node: node.right, locals: frame.locals, stage: 0, values: [] }); }
          } else this.complete(frame.values[1]);
          continue;
        }
        if (frame.stage === 0) {
          frame.children = children(node);
          frame.stage = 1;
        }
        if (frame.values.length < frame.children!.length) {
          this.frames.push({ node: frame.children![frame.values.length], locals: frame.locals, stage: 0, values: [] });
          continue;
        }
        if (node.kind === "call" && node.receiver && node.name === "dataUrl") {
          if (node.args.length) throw new PlateFailure({ type: "TypeError", text: "dataUrl() takes no arguments", range: node.range });
          if (!this.context.resourceDataUrl) throw new PlateFailure({ type: "TypeError", text: "No resource loader is available for dataUrl()", range: node.range });
          // The frame remains intact until the effect resolves. Earlier evaluations are never repeated.
          this.complete(await this.context.resourceDataUrl(frame.values[0]));
          continue;
        }
        if (node.kind === "call") {
          const receiver = node.receiver ? frame.values[0] : undefined;
          const args = frame.values.slice(node.receiver ? 1 : 0);
          const definition = this.context.functions?.find(item => item.name === node.name &&
            (node.receiver ? item.receiverType !== undefined && matchesType(item.receiverType, receiver) : !item.receiverType));
          if (definition?.source || definition?.content) {
            if (args.length !== definition.parameters.length)
              throw new PlateFailure({ type: "TypeError", text: `${definition.name} expects ${definition.parameters.length} arguments`, range: node.range });
            for (let i = 0; i < args.length; i++) if (!matchesType(definition.parameterTypes?.[i], args[i]))
              throw new PlateFailure({ type: "TypeError", text: `Argument '${definition.parameters[i]}' expects ${definition.parameterTypes?.[i]}`, range: node.range });
            const invocation = { receiver, ...Object.fromEntries(definition.parameters.map((name, i) => [name, args[i]])) };
            const bodyContext: PlateContext = { ...this.context, input: definition.scriptDeclared ? this.context.input : invocation,
              functions: definition.operator ? this.context.functions?.filter(item => item !== definition) : this.context.functions };
            const locals = Object.create(frame.locals) as Locals;
            for (const [name, value] of Object.entries(invocation))
              Object.defineProperty(locals, name, { value, writable: false, enumerable: true });
            Object.defineProperty(locals, "this", { value: receiver, writable: false, enumerable: true });
            Object.defineProperty(locals, "self", { value: receiver, writable: false, enumerable: true });
            Object.defineProperty(locals, "input", { value: bodyContext.input, writable: false, enumerable: true });
            const content = definition.content ?? parseExpression(definition.source!).value;
            if (!content) throw new PlateFailure({ type: "ParseError", text: `Invalid body of ${definition.name}`, range: node.range });
            const evaluated = "segments" in content
              ? await evaluateTemplateAsync(content, bodyContext, this.context.outputMode ?? "text")
              : await new PlateExpressionContinuation(content, bodyContext, locals).run();
            if (evaluated.reasons.length) throw new PlateFailure(evaluated.reasons[0]);
            if ("segments" in content) {
              if (!this.context.append) throw new PlateFailure({ type: "EvaluationError", text: "Template instruction requires an output sink", range: node.range });
              this.context.append(String(evaluated.value)); this.complete(null);
            } else {
              if (evaluated.value != null && !matchesType(definition.resultType, evaluated.value))
                throw new PlateFailure({ type: "TypeError", text: `${definition.name} must return ${definition.resultType}`, range: node.range });
              this.complete(evaluated.value);
            }
            continue;
          }
        }
        this.complete(await evalNode(rebuild(node, frame.values), this.context, frame.locals, 0));
        } catch (error) {
          if (!(error instanceof LoopSignal)) throw error;
          let index = this.frames.length - 1;
          while (index >= 0 && !["forEach", "while", "repeat"].includes(this.frames[index].node.kind)) index--;
          if (index < 0) throw error;
          this.frames.length = index + 1;
          const loop = this.frames[index];
          if (error.kind === "break") {
            this.complete(null);
          } else if (loop.node.kind === "while") {
            loop.stage = 2;
          } else {
            loop.values.length = 1;
          }
        }
      }
      return { value: this.result, reasons: [] };
    } catch (error) { return { reasons: [reason(error, this.frames.at(-1)?.node.range ?? { from: 0, to: 0 })] }; }
  }
}

function containsResourceEffect(node: Expression): boolean {
  if (node.kind === "call") return true;
  return children(node).some(containsResourceEffect);
}

function children(node: Expression): Expression[] {
  switch (node.kind) {
    case "block": return node.expressions;
    case "bind": return [node.value];
    case "assign": return [node.value, ...(node.target.kind === "property" ? [node.target.receiver]
      : node.target.kind === "index" ? [node.target.receiver, node.target.index] : [])];
    case "ifStatement": case "conditional": return [node.test, node.yes, ...node.no ? [node.no] : []];
    case "forEach": return [node.source, node.body];
    case "while": return [node.test, node.body];
    case "repeat": return [node.count, node.body];
    case "switch": return [node.selector, ...node.choices.flatMap(choice => [
      ...choice.value ? [choice.value] : [], ...choice.when ? [choice.when] : [], choice.body])];
    case "array": case "typedCollection": return node.elements;
    case "property": return [node.receiver];
    case "index": return [node.receiver, node.index];
    case "unary": return [node.operand];
    case "binary": return [node.left, node.right];
    case "typed": return [...node.positional, ...Object.values(node.named)];
    case "call": return [...node.receiver ? [node.receiver] : [], ...node.args];
    default: return [];
  }
}

function rebuild(node: Expression, values: unknown[]): Expression {
  const at = (index: number) => literal(values[index], node.range);
  switch (node.kind) {
    case "bind": return { ...node, value: at(0) };
    case "assign": return { ...node, value: at(0), target: node.target.kind === "property"
      ? { ...node.target, receiver: at(1) } : node.target.kind === "index"
        ? { ...node.target, receiver: at(1), index: at(2) } : node.target };
    case "array": case "typedCollection": return { ...node, elements: values.map((_, i) => at(i)) };
    case "property": return { ...node, receiver: at(0) };
    case "index": return { ...node, receiver: at(0), index: at(1) };
    case "unary": return { ...node, operand: at(0) };
    case "binary": return { ...node, left: at(0), right: at(1) };
    case "typed": return { ...node, positional: node.positional.map((_, i) => at(i)),
      named: Object.fromEntries(Object.keys(node.named).map((name, i) => [name, at(node.positional.length + i)])) };
    case "call": return { ...node, receiver: node.receiver ? at(0) : undefined,
      args: node.args.map((_, i) => at(i + (node.receiver ? 1 : 0))) };
    default: throw new Error(`Unsupported asynchronous PlateScript construct: ${node.kind}`);
  }
}

/** Browser entry point. The same parsed template can be resumed after a resource effect. */
export async function evaluateTemplateAsync(template: PlateTemplate | string, context: PlateContext,
  mode: "text" | "html" = "text"): Promise<PlateResult<string>> {
  const parsed = typeof template === "string" ? parseTemplate(mode === "html" ? expandHtmlStructure(template) : template)
    : { value: template, reasons: [] } as PlateResult<PlateTemplate>;
  if (parsed.reasons.length) return { reasons: parsed.reasons };
  const segments = parsed.value!.segments;
  const functions = [...context.functions ?? []];
  let output = "";
  const execute = async (from: number, to: number, values: Locals): Promise<PlateResult<null>> => {
    for (let i = from; i < to; i++) {
      const segment = segments[i];
      if (segment.kind === "text") { output += segment.text; continue; }
      const scoped: PlateContext = { ...context, values, functions, outputMode: mode,
        internalRootScript: segment.kind === "silent", append: text => { output += text; },
        emit: value => { output += escapedOutput(value, scoped, mode); } };
      if (segment.kind === "instruction") {
        const source = segment.source;
        if (source === "break()" || source === "continue()")
          throw new LoopSignal(source.slice(0, -2) as "break" | "continue", segment.range);
        const switchPlan = scanTemplateSwitch(segments, i, to);
        if (switchPlan) {
          if (switchPlan.reasons.length) return { reasons: switchPlan.reasons };
          const plan = switchPlan.value!;
          const read = async (expression: string, from: number): Promise<PlateResult<unknown>> => {
            const parsed = parseExpression(expression, from);
            return parsed.reasons.length ? { reasons: parsed.reasons }
              : new PlateExpressionContinuation(parsed.value!, scoped).run();
          };
          const selector = await read(plan.selector, plan.selectorFrom);
          if (selector.reasons.length) return { reasons: selector.reasons };
          let selected = plan.clauses.find(clause => clause.kind === "default");
          for (const clause of plan.clauses) {
            if (clause.kind === "default") continue;
            const candidate = await read(clause.expression!, clause.expressionFrom!);
            if (candidate.reasons.length) return { reasons: candidate.reasons };
            if (clause.kind === "when" && typeof candidate.value !== "boolean")
              return { reasons: [{ type: "TypeError", text: "switch when condition must be boolean",
                range: segments[clause.from - 1].range }] };
            if (clause.kind === "when" ? candidate.value : candidate.value === selector.value) {
              selected = clause; break;
            }
          }
          if (selected) {
            const result = await execute(selected.from, selected.to, Object.create(values) as Locals);
            if (result.reasons.length) return result;
          }
          i = plan.end; continue;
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
            else if (next.source === "end") { if (!nesting) { end = j; break; } nesting--; }
            else if (!nesting && (next.source === "else" || next.source === "empty")) branch = j;
          }
          if (end < 0) return { reasons: [{ type: "ParseError", text: `Missing %(end) for ${source.split("(")[0]}`, range: segment.range }] };
          const valueSource = loop ? loop.collection : conditional ? conditional[1] : repeat ? repeat[1] : whileLoop![1];
          const expression = parseExpression(valueSource, segment.range.from + 2 + source.indexOf(valueSource));
          if (expression.reasons.length) return { reasons: expression.reasons };
          const test = await new PlateExpressionContinuation(expression.value!, scoped).run();
          if (test.reasons.length) return { reasons: test.reasons };
          if (loop) {
            const items = test.value;
            if (loop.valueName ? !(items instanceof Map) : items instanceof Map)
              return { reasons: [{ type: "TypeError", text: loop.valueName ? "Map foreach requires a map" : "Map foreach requires key and value bindings", range: segment.range }] };
            if (items == null || typeof items === "string" ||
                typeof (items as Iterable<unknown>)[Symbol.iterator] !== "function")
              return { reasons: [{ type: "TypeError", text: "foreach requires an iterable collection", range: segment.range }] };
            let count = 0;
            for (const item of items as Iterable<unknown>) {
              if (++count > 100_000) return { reasons: [{ type: "EvaluationError", text: "foreach exceeded the iteration limit", range: segment.range }] };
              const nested = Object.create(values) as Locals;
              const [key, value] = loop.valueName ? item as [unknown, unknown] : [item, undefined];
              Object.defineProperty(nested, loop.name, { value: key, writable: false, enumerable: true });
              if (loop.valueName) Object.defineProperty(nested, loop.valueName, { value, writable: false, enumerable: true });
              try {
                const result = await execute(i + 1, branch < 0 ? end : branch, nested);
                if (result.reasons.length) return result;
              } catch (signal) {
                if (!(signal instanceof LoopSignal)) throw signal;
                if (signal.kind === "break") break;
                continue;
              }
            }
            if (!count && branch >= 0) { const result = await execute(branch + 1, end, Object.create(values) as Locals);
              if (result.reasons.length) return result; }
          } else if (repeat) {
            if (!Number.isInteger(test.value) || (test.value as number) < 0 || (test.value as number) > 100_000)
              return { reasons: [{ type: "TypeError", text: "repeat requires a nonnegative integer count", range: segment.range }] };
            for (let index = 0; index < (test.value as number); index++) {
              const nested = Object.create(values) as Locals;
              if (repeat[2]) Object.defineProperty(nested, repeat[2], { value: index, writable: false, enumerable: true });
              try {
                const result = await execute(i + 1, end, nested);
                if (result.reasons.length) return result;
              } catch (signal) {
                if (!(signal instanceof LoopSignal)) throw signal;
                if (signal.kind === "break") break;
                continue;
              }
            }
          } else if (whileLoop) {
            let active = test.value, iterations = 0;
            while (active) {
              if (++iterations > 100_000) return { reasons: [{ type: "EvaluationError", text: "while exceeded the iteration limit", range: segment.range }] };
              try {
                const result = await execute(i + 1, end, Object.create(values) as Locals);
                if (result.reasons.length) return result;
              } catch (signal) {
                if (!(signal instanceof LoopSignal)) throw signal;
                if (signal.kind === "break") break;
                continue;
              }
              const again = await new PlateExpressionContinuation(expression.value!, scoped).run();
              if (again.reasons.length) return { reasons: again.reasons };
              active = again.value;
            }
          } else {
            const start = test.value ? i + 1 : branch + 1;
            const stop = test.value ? branch < 0 ? end : branch : end;
            if (test.value || branch >= 0) { const result = await execute(start, stop, Object.create(values) as Locals);
              if (result.reasons.length) return result; }
          }
          i = end; continue;
        }
        if (source === "end" || source === "else" || source === "empty" || source === "default" ||
            /^(?:case|when)\s*\(/.test(source))
          return { reasons: [{ type: "ParseError", text: `Unmatched %(${source})`, range: segment.range }] };
        const expression = parseExpression(source, segment.range.from + 2);
        if (expression.reasons.length) return { reasons: expression.reasons };
        const result = await new PlateExpressionContinuation(expression.value!, scoped).run();
        if (result.reasons.length) return { reasons: result.reasons };
        continue;
      }
      const evaluated = await new PlateExpressionContinuation(segment.expression, scoped).run();
      if (evaluated.reasons.length) return { reasons: evaluated.reasons };
      if (segment.kind === "output") output += escapedOutput(evaluated.value, scoped, mode);
    }
    return { value: null, reasons: [] };
  };
  let result: PlateResult<null>;
  try { result = await execute(0, segments.length, context.values ?? {}); }
  catch (signal) {
    if (!(signal instanceof LoopSignal)) throw signal;
    return { reasons: [{ type: "TypeError", text: `${signal.kind} requires a loop`, range: signal.range }] };
  }
  return result.reasons.length ? { reasons: result.reasons } : { value: output, reasons: [] };
}
