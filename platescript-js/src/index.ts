/** PlateScript's portable source positions use UTF-16 offsets, like browser editors. */
export type SourceRange = { from: number; to: number };
export type PlateReason = { type: "ParseError" | "TypeError" | "EvaluationError"; text: string; range: SourceRange };
export type PlateResult<T> = { value: T; reasons: [] } | { value?: never; reasons: PlateReason[] };
export type PlateType = { signature: string; kind: "entity" | "enum" | "scalar" | "collection";
  properties?: Record<string, string>; constants?: readonly string[] };
export interface PlateTypeCatalog { resolve(signature: string): PlateType | undefined }
export type PlateFunction = { name: string; parameters: readonly string[]; parameterTypes?: readonly string[];
  resultType?: string; receiverType?: string;
  /** Optional operator spelling for a member implementation; parsed with normal precedence. */
  operator?: string;
  /** An already parsed body. It takes precedence over source and needs no parser at call time. */
  content?: Expression | PlateTemplate;
  /** Template content emits to the caller's sink when used as an instruction. */
  kind?: "function" | "instruction";
  native?: (receiver: unknown, args: unknown[], context: PlateContext) => unknown;
  source?: string };
export type PlateContext = { input: unknown; inputType?: string; types?: PlateTypeCatalog;
  functions?: readonly PlateFunction[]; values?: Record<string, unknown>;
  /** Output sink available while evaluating a template or an instruction body. */
  emit?: (value: unknown) => void;
  /** Raw template text sink, used when a modeled template is an instruction body. */
  append?: (text: string) => void;
  outputMode?: "text" | "html";
  internalDepth?: number;
  /** Internal: top-level silent script definitions are visible to later template segments. */
  internalRootScript?: boolean;
  readProperty?: (value: unknown, name: string) => unknown;
  construct?: (signature: string, values: Record<string, unknown>) => unknown;
  projectTemporal?: (original: unknown, shifted: Date) => unknown;
  locale?: string; zone?: string };

export type Expression =
  | { kind: "block"; expressions: Expression[]; range: SourceRange }
  | { kind: "declare"; definition: PlateFunction; range: SourceRange }
  | { kind: "literal"; value: unknown; range: SourceRange }
  | { kind: "name"; name: string; range: SourceRange }
  | { kind: "enum"; typeName?: string; constant: string; range: SourceRange }
  | { kind: "unary"; operator: string; operand: Expression; range: SourceRange }
  | { kind: "binary"; operator: string; left: Expression; right: Expression; range: SourceRange }
  | { kind: "conditional"; test: Expression; yes: Expression; no: Expression; range: SourceRange }
  | { kind: "property"; receiver: Expression; name: string; range: SourceRange }
  | { kind: "index"; receiver: Expression; index: Expression; range: SourceRange }
  | { kind: "call"; receiver?: Expression; name: string; args: Expression[]; range: SourceRange }
  | { kind: "typed"; typeName: string; positional: Expression[]; named: Record<string, Expression>; range: SourceRange };
export type PlateSegment = { kind: "text"; text: string; range: SourceRange }
  | { kind: "output" | "silent"; expression: Expression; range: SourceRange };
export type PlateTemplate = { source: string; segments: PlateSegment[] };

const ok = <T>(value: T): PlateResult<T> => ({ value, reasons: [] });
const fail = <T>(type: PlateReason["type"], text: string, range: SourceRange): PlateResult<T> =>
  ({ reasons: [{ type, text, range }] });
type Token = { text: string; range: SourceRange; value?: unknown };

function tokenize(source: string, offset: number): PlateResult<Token[]> {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    const start = i;
    const rest = source.slice(i);
    const number = /^(?:\d+(?:\.\d+)?)/.exec(rest);
    const name = /^[A-Za-z_][\w]*/.exec(rest);
    if (number) { i += number[0].length; tokens.push({ text: number[0], value: Number(number[0]), range: { from: offset + start, to: offset + i } }); continue; }
    if (name) { i += name[0].length; tokens.push({ text: name[0], range: { from: offset + start, to: offset + i } }); continue; }
    if (source[i] === '"' || source[i] === "'") {
      const quote = source[i++]; let value = ""; let closed = false;
      while (i < source.length) {
        const char = source[i++];
        if (char === quote) { closed = true; break; }
        if (char === "\\" && i < source.length) {
          const escaped = source[i++]; value += ({ n: "\n", r: "\r", t: "\t" } as Record<string, string>)[escaped] ?? escaped;
        } else value += char;
      }
      if (!closed) return fail("ParseError", "Unterminated string literal", { from: offset + start, to: offset + i });
      tokens.push({ text: source.slice(start, i), value, range: { from: offset + start, to: offset + i } }); continue;
    }
    const symbol = ["::", "==", "!=", "<=", ">=", "&&", "||"].find(item => rest.startsWith(item)) ?? source[i];
    if (!"+-*/%().,{}[]?:!<>".includes(symbol) && symbol !== "::" && !["==", "!=", "<=", ">=", "&&", "||"].includes(symbol))
      return fail("ParseError", `Unexpected character '${symbol}'`, { from: offset + i, to: offset + i + 1 });
    i += symbol.length; tokens.push({ text: symbol, range: { from: offset + start, to: offset + i } });
  }
  tokens.push({ text: "<eof>", range: { from: offset + i, to: offset + i } });
  return ok(tokens);
}

class ExpressionParser {
  private at = 0;
  private issue?: PlateReason;
  constructor(private readonly tokens: Token[]) {}
  private peek() { return this.tokens[this.at]; }
  private take() { return this.tokens[this.at++]; }
  private expect(text: string): Token {
    const token = this.peek();
    if (token.text === text) return this.take();
    this.issue ??= { type: "ParseError", text: `Expected '${text}', found '${token.text}'`, range: token.range };
    return token;
  }
  parse(): PlateResult<Expression> {
    const expression = this.expression();
    if (!this.issue && this.peek().text !== "<eof>") this.issue = {
      type: "ParseError", text: `Unexpected token '${this.peek().text}'`, range: this.peek().range };
    return this.issue ? { reasons: [this.issue] } : ok(expression);
  }
  private expression(min = 0): Expression {
    let left = this.prefix();
    while (!this.issue) {
      const token = this.peek();
      if (token.text === "." && 12 >= min) {
        this.take(); const member = this.take();
        if (!/^[A-Za-z_]\w*$/.test(member.text)) { this.issue = { type: "ParseError", text: "Expected a member name", range: member.range }; break; }
        if (this.peek().text === "(") {
          this.take(); const args = this.arguments(")");
          left = { kind: "call", receiver: left, name: member.text, args, range: { from: left.range.from, to: this.tokens[this.at - 1].range.to } };
        } else left = { kind: "property", receiver: left, name: member.text, range: { from: left.range.from, to: member.range.to } };
        continue;
      }
      if (token.text === "[" && 12 >= min) {
        this.take(); const index = this.expression(); const end = this.expect("]");
        left = { kind: "index", receiver: left, index, range: { from: left.range.from, to: end.range.to } }; continue;
      }
      if (token.text === "(" && left.kind === "name" && 12 >= min) {
        this.take(); const args = this.arguments(")");
        left = { kind: "call", name: left.name, args, range: { from: left.range.from, to: this.tokens[this.at - 1].range.to } }; continue;
      }
      if (token.text === "{" && left.kind === "name" && 12 >= min) {
        this.take(); const positional: Expression[] = []; const named: Record<string, Expression> = {};
        while (this.peek().text !== "}" && this.peek().text !== "<eof>" && !this.issue) {
          if (/^[A-Za-z_]\w*$/.test(this.peek().text) && this.tokens[this.at + 1]?.text === ":") {
            const name = this.take().text; this.take(); named[name] = this.expression();
          } else positional.push(this.expression());
          if (this.peek().text !== ",") break;
          this.take();
        }
        const end = this.expect("}");
        left = { kind: "typed", typeName: left.name, positional, named, range: { from: left.range.from, to: end.range.to } }; continue;
      }
      const priority = ({ "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4,
        "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 } as Record<string, number>)[token.text];
      if (token.text === "?" && min <= 0) {
        this.take(); const yes = this.expression(); this.expect(":"); const no = this.expression();
        left = { kind: "conditional", test: left, yes, no, range: { from: left.range.from, to: no.range.to } }; continue;
      }
      if (!priority || priority < min) break;
      this.take(); const right = this.expression(priority + 1);
      left = { kind: "binary", operator: token.text, left, right, range: { from: left.range.from, to: right.range.to } };
    }
    return left;
  }
  private arguments(end: string): Expression[] {
    const args: Expression[] = [];
    while (this.peek().text !== end && this.peek().text !== "<eof>" && !this.issue) {
      args.push(this.expression()); if (this.peek().text !== ",") break; this.take();
    }
    this.expect(end); return args;
  }
  private prefix(): Expression {
    const token = this.take();
    if (token.text === "(" ) { const value = this.expression(); this.expect(")"); return value; }
    if (["!", "+", "-"].includes(token.text)) {
      const operand = this.expression(7); return { kind: "unary", operator: token.text, operand, range: { from: token.range.from, to: operand.range.to } };
    }
    if (token.value !== undefined) return { kind: "literal", value: token.value, range: token.range };
    if (["true", "false", "null"].includes(token.text)) return { kind: "literal", value: token.text === "null" ? null : token.text === "true", range: token.range };
    if (token.text === "::") {
      const constant = this.take(); return { kind: "enum", constant: constant.text, range: { from: token.range.from, to: constant.range.to } };
    }
    if (/^[A-Za-z_]\w*$/.test(token.text)) {
      let qualified = token.text; let cursor = this.at;
      while (this.tokens[cursor]?.text === "." && /^[A-Za-z_]\w*$/.test(this.tokens[cursor + 1]?.text ?? "")) {
        qualified += "." + this.tokens[cursor + 1].text; cursor += 2;
      }
      if (this.tokens[cursor]?.text === "::") {
        this.at = cursor + 1; const constant = this.take();
        return { kind: "enum", typeName: qualified, constant: constant.text,
          range: { from: token.range.from, to: constant.range.to } };
      }
      return { kind: "name", name: token.text, range: token.range };
    }
    this.issue ??= { type: "ParseError", text: `Expected expression, found '${token.text}'`, range: token.range };
    return { kind: "literal", value: null, range: token.range };
  }
}

export function parseExpression(source: string, offset = 0): PlateResult<Expression> {
  const special = parseDeclarationOrBlock(source, offset);
  if (special) return special;
  const tokens = tokenize(source, offset);
  return tokens.reasons.length ? { reasons: tokens.reasons } : new ExpressionParser(tokens.value!).parse();
}

function parseDeclarationOrBlock(source: string, offset: number): PlateResult<Expression> | undefined {
  const trimmed = source.trim();
  const from = offset + source.indexOf(trimmed);
  const range = { from, to: from + trimmed.length };
  const whole = trimmed.startsWith("{") && balancedEnd(trimmed, 0, "{", "}") === trimmed.length - 1;
  if (whole) return parseBlock(trimmed.slice(1, -1), from + 1, range);
  if (splitTopLevel(trimmed, ";").length > 1) return parseBlock(trimmed, from, range);
  if (trimmed.startsWith("function ") || trimmed.startsWith("operator ")) {
    const operator = trimmed.startsWith("operator ");
    const keyword = operator ? "operator" : "function";
    const open = trimmed.indexOf("(", keyword.length);
    if (open < 0) return fail("ParseError", "Missing function parameter list", range);
    const declaredName = trimmed.slice(keyword.length, open).trim();
    if (!operator && !/^[A-Za-z_]\w*$/.test(declaredName)) return fail("ParseError", `Invalid function name '${declaredName}'`, range);
    if (operator && !["+", "-", "*", "/", "==", "!=", "<", "<=", ">", ">=", "[]"].includes(declaredName))
      return fail("ParseError", `Unsupported operator '${declaredName}'`, range);
    const close = balancedEnd(trimmed, open, "(", ")");
    if (close < 0) return fail("ParseError", "Unclosed function parameter list", range);
    const tail = trimmed.slice(close + 1).trim();
    const bodyOpen = tail.indexOf("{");
    if (!tail.startsWith(":") || bodyOpen < 0 || balancedEnd(tail, bodyOpen, "{", "}") !== tail.length - 1)
      return fail("ParseError", "Function needs a result type and a braced body", range);
    const resultType = tail.slice(1, bodyOpen).trim();
    if (!resultType) return fail("ParseError", "Missing function result type", range);
    const parameters = splitTopLevel(trimmed.slice(open + 1, close), ",", true).filter(Boolean).map(part => part.trim());
    const declared = parameters.map(part => /^([A-Za-z_]\w*)\s*:\s*(.+)$/.exec(part));
    if (declared.some(match => !match)) return fail("ParseError", "Every parameter needs a name and a type", range);
    const names = declared.map(match => match![1]);
    if (new Set(names).size !== names.length) return fail("ParseError", "Duplicate function parameter", range);
    if (operator && (names.length !== 2 || names[0] !== "this"))
      return fail("ParseError", "A binary operator needs (this: Type, other: Type)", range);
    const body = parseBlock(tail.slice(bodyOpen + 1, -1), from + trimmed.indexOf(tail) + bodyOpen + 1,
      { from: from + trimmed.indexOf(tail) + bodyOpen, to: range.to });
    if (body.reasons.length) return body;
    const operatorNames: Record<string, string> = { "+": "add", "-": "subtract", "*": "multiply", "/": "divide", "[]": "get",
      "==": "eq", "!=": "ne", "<": "lt", "<=": "le", ">": "gt", ">=": "ge" };
    const definition: PlateFunction = { name: operator ? operatorNames[declaredName] : declaredName,
      parameters: names[0] === "this" ? names.slice(1) : names,
      parameterTypes: declared.slice(names[0] === "this" ? 1 : 0).map(match => match![2].trim()), resultType,
      receiverType: names[0] === "this" ? declared[0]![2].trim() : undefined,
      operator: operator ? declaredName : undefined, content: body.value! };
    return ok({ kind: "declare", definition, range });
  }
  return undefined;
}

function parseBlock(body: string, offset: number, range: SourceRange): PlateResult<Expression> {
  const expressions: Expression[] = [];
  let cursor = 0;
  for (const statement of splitTopLevel(body, ";")) {
    const start = body.indexOf(statement, cursor);
    cursor = start + statement.length + 1;
    const code = statement.trim();
    if (!code) continue;
    const parsed = parseExpression(code, offset + start + statement.indexOf(code));
    if (parsed.reasons.length) return parsed;
    expressions.push(parsed.value!);
  }
  return expressions.length ? ok({ kind: "block", expressions, range })
    : fail("ParseError", "Empty function body", range);
}

function splitTopLevel(source: string, separator: string, generic = false): string[] {
  const result: string[] = []; let start = 0; let depth = 0; let quote = "";
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quote) { if (char === quote && source[i - 1] !== "\\") quote = ""; continue; }
    if (char === "'" || char === '"') { quote = char; continue; }
    if ("([{<".includes(char) && (char !== "<" || generic)) depth++;
    else if (")]}".includes(char) || (generic && char === ">")) depth--;
    else if (char === separator && depth === 0) { result.push(source.slice(start, i)); start = i + 1; }
  }
  result.push(source.slice(start));
  return result;
}

function balancedEnd(source: string, open: number, opening: string, closing: string): number {
  let depth = 0; let quote = "";
  for (let i = open; i < source.length; i++) {
    const char = source[i];
    if (quote) { if (char === quote && source[i - 1] !== "\\") quote = ""; continue; }
    if (char === "'" || char === '"') { quote = char; continue; }
    if (char === opening) depth++;
    else if (char === closing && --depth === 0) return i;
  }
  return -1;
}

/** A resumable scanner: a caller decides how many UTF-16 units each UI slice consumes. */
export class PlateParseTask {
  private cursor = 0;
  private textFrom = 0;
  private marker?: { kind: "output" | "silent"; from: number; codeFrom: number; depth: number; quote: string; escaped: boolean };
  private segments: PlateSegment[] = [];
  private reasons: PlateReason[] = [];
  private complete = false;
  constructor(private readonly source: string) {}
  step(maxUnits = 4096): { done: boolean; progress: number; result?: PlateResult<PlateTemplate> } {
    let processed = 0;
    while (!this.complete && processed++ < maxUnits) {
      if (this.cursor >= this.source.length) {
        if (this.marker) this.reasons.push({ type: "ParseError", text: "Unclosed template expression",
          range: { from: this.marker.from, to: this.source.length } });
        else if (this.textFrom < this.cursor) this.segments.push({ kind: "text", text: this.source.slice(this.textFrom),
          range: { from: this.textFrom, to: this.cursor } });
        this.complete = true; break;
      }
      const i = this.cursor; const char = this.source[i];
      if (!this.marker) {
        if ((char === "$" || char === "%") && this.source[i + 1] === "{") {
          if (i > this.textFrom) this.segments.push({ kind: "text", text: this.source.slice(this.textFrom, i), range: { from: this.textFrom, to: i } });
          this.marker = { kind: char === "$" ? "output" : "silent", from: i, codeFrom: i + 2, depth: 0, quote: "", escaped: false };
          this.cursor += 2; continue;
        }
        if (char === "%" && this.source[i + 1] === "(") this.reasons.push({ type: "ParseError",
          text: "Template instructions require the structural PlateScript evaluator", range: { from: i, to: i + 2 } });
        this.cursor++; continue;
      }
      const marker = this.marker; this.cursor++;
      if (marker.quote) {
        if (marker.escaped) marker.escaped = false;
        else if (char === "\\") marker.escaped = true;
        else if (char === marker.quote) marker.quote = "";
      } else if (char === "'" || char === '"') marker.quote = char;
      else if (char === "{" || char === "(" || char === "[") marker.depth++;
      else if (char === "}" && marker.depth === 0) {
        const parsed = parseExpression(this.source.slice(marker.codeFrom, i), marker.codeFrom);
        if (parsed.reasons.length) this.reasons.push(...parsed.reasons);
        else this.segments.push({ kind: marker.kind, expression: parsed.value!, range: { from: marker.from, to: this.cursor } });
        this.marker = undefined; this.textFrom = this.cursor;
      } else if (char === "}" || char === ")" || char === "]") marker.depth--;
    }
    return { done: this.complete, progress: this.source.length ? this.cursor / this.source.length : 1,
      result: this.complete ? this.reasons.length ? { reasons: this.reasons } : ok({ source: this.source, segments: this.segments }) : undefined };
  }
}

export function parseTemplate(source: string): PlateResult<PlateTemplate> {
  const task = new PlateParseTask(source); let state;
  do state = task.step(); while (!state.done);
  return state.result!;
}

export { evaluateExpression, evaluateTemplate, evaluateHtmlDom, validateExpression, PlateEvaluationTask } from "./evaluate.js";
export { HiconicTypeCatalog } from "./hiconic.js";
export type { HiconicReflectedType, HiconicTypeReflection } from "./hiconic.js";
