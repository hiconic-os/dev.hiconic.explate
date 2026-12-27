import { parseExpression, type Expression, type PlateReason, type SyntaxSpan } from "./index.js";
import { withoutForeachPromote } from "./foreachSyntax.js";

/** An incomplete editor tree is useful for navigation, but must never be evaluated as finished code. */
export type EditorExpression = { expression?: Expression; reasons: PlateReason[]; cursor: number; synthetic: boolean;
  state: "complete" | "incomplete" | "invalid" };

/** Parse a template instruction header with the same expression grammar used by the language. */
export function parseEditorInstruction(source: string, offset = 0): { expression?: Expression; nameRange?: {from: number; to: number} } {
  const start = source.search(/\S/);
  if (start < 0) return {};
  const name = /^[A-Za-z_][\w-]*/.exec(source.slice(start))?.[0];
  if (!name) return {};
  const nameRange = { from: offset + start, to: offset + start + name.length };
  const code = source.trimEnd();
  const expression = name === "foreach" ? withoutForeachPromote(code) ?? code : code;
  const control = /^(?:foreach|if|while|repeat|switch)$/.test(name);
  const candidate = control && expression.includes("(")
    ? `${expression}${expression.endsWith(")") ? "" : ")"} {}` : expression.trim() === name ? `${expression}()` : expression;
  const complete = parseExpression(candidate, offset);
  return { expression: complete.value ?? parseEditorExpression(candidate, offset).expression, nameRange };
}

/** Parse the text up to the caret. Missing closing delimiters are supplied only in this throwaway parse. */
export function parseEditorExpression(source: string, offset = 0): EditorExpression {
  const cursor = offset + source.length;
  const stack: string[] = [];
  let quote = "", escaped = false;
  for (const char of source) {
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === "\"" || char === "'") { quote = char; continue; }
    if (char === "(") stack.push(")");
    else if (char === "[") stack.push("]");
    else if (char === "{") stack.push("}");
    else if (char === stack.at(-1)) stack.pop();
  }
  // The missing quote is supplied only to the editor tree. The original source
  // remains incomplete, so the evaluator cannot accidentally consume this tree.
  const needsOperand = !quote && /(?:[.!,=+*/%?:<>-]|\bof|\bin)$/.test(source.trimEnd());
  const prefix = needsOperand ? "__plate_cursor__" : "";
  const candidate = source + (quote ? quote : "") + prefix + stack.reverse().join("");
  const parsed = parseExpression(candidate, offset);
  const synthetic = Boolean(quote || prefix || candidate.length !== source.length);
  if (!parsed.reasons.length) return { expression: parsed.value, reasons: [], cursor, synthetic,
    state: synthetic ? "incomplete" : "complete" };
  const recovered = recoverStatements(candidate, offset, cursor);
  return { expression: recovered, reasons: parsed.reasons, cursor, synthetic: true,
    state: recovered ? "invalid" : synthetic ? "incomplete" : "invalid" };
}

/** Preserve valid statements on both sides of a damaged statement in an editor block. */
function recoverStatements(source: string, offset: number, cursor: number): Expression | undefined {
  let body = source, bodyOffset = offset;
  const trimmed = source.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    const opening = source.indexOf("{");
    body = source.slice(opening + 1, source.lastIndexOf("}"));
    bodyOffset += opening + 1;
  }
  const parts: { source: string; from: number }[] = [];
  let start = 0, depth = 0, quote = "", escaped = false, controlBody = false;
  const flush = (end: number) => {
    parts.push({ source: body.slice(start, end), from: bodyOffset + start });
    start = end;
  };
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if ("([{".includes(char)) {
      if (char === "{" && depth === 0)
        controlBody = /^(?:if|foreach|while|repeat|switch)\s*\(/.test(body.slice(start, i).trim());
      depth++;
    }
    else if (")]}".includes(char)) {
      depth--;
      if (char === "}" && depth === 0 && controlBody) {
        const rest = body.slice(i + 1).trimStart();
        // A control body can end a statement without a semicolon. Keep an
        // adjacent else attached to its if and avoid splitting postfix access.
        if (rest && !/^(?:else\b|[.([?])/.test(rest)) flush(i + 1);
        controlBody = false;
      }
    }
    else if (char === ";" && depth === 0) {
      flush(i); start = i + 1;
    }
  }
  parts.push({ source: body.slice(start), from: bodyOffset + start });
  if (parts.length < 2) return undefined;
  const expressions: Expression[] = [];
  for (const part of parts) {
    const code = part.source.trim();
    if (!code) continue;
    const parsed = parseExpression(code, part.from + part.source.indexOf(code));
    if (!parsed.reasons.length && parsed.value) expressions.push(parsed.value);
  }
  return expressions.length ? { kind: "block", expressions,
    range: { from: offset, to: cursor } } : undefined;
}

export function expressionChildren(node: Expression): Expression[] {
  switch (node.kind) {
    case "block": return node.expressions;
    case "declare": return node.definition.content && "kind" in node.definition.content ? [node.definition.content as Expression] : [];
    case "bind": return [node.value];
    case "assign": return [node.target, node.value];
    case "ifStatement": return [node.test, node.yes, ...(node.no ? [node.no] : [])];
    case "forEach": return [node.source, node.body];
    case "while": return [node.test, node.body];
    case "repeat": return [node.count, node.body];
    case "switch": return [node.selector, ...node.choices.flatMap(choice => [
      ...(choice.value ? [choice.value] : []), ...(choice.when ? [choice.when] : []), choice.body])];
    case "array": case "typedCollection": return node.elements;
    case "unary": return [node.operand];
    case "binary": return [node.left, node.right];
    case "conditional": return [node.test, node.yes, node.no];
    case "property": return [node.receiver];
    case "index": return [node.receiver, node.index];
    case "call": return [...(node.receiver ? [node.receiver] : []), ...node.args];
    case "typed": return [...node.positional, ...Object.values(node.named)];
    default: return [];
  }
}

/** Positions consumed by editor features. All nested spans come from parser tokens. */
export function syntaxIndex(root: Expression): SyntaxSpan[] {
  const spans: SyntaxSpan[] = [];
  const visit = (node: Expression) => {
    spans.push(...node.syntax ?? []);
    for (const child of expressionChildren(node)) visit(child);
  };
  visit(root);
  return spans.sort((a, b) => a.range.from - b.range.from || a.range.to - b.range.to);
}

export function smallestExpressionAt(root: Expression, position: number): Expression | undefined {
  if (position < root.range.from || position > root.range.to) return;
  for (const child of expressionChildren(root)) {
    const nested = smallestExpressionAt(child, position);
    if (nested) return nested;
  }
  return root;
}
