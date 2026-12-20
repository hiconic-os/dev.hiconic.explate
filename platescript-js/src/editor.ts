import { parseExpression, type Expression, type PlateReason, type SyntaxSpan } from "./index.js";

export type EditorExpression = { expression?: Expression; reasons: PlateReason[]; cursor: number; synthetic: boolean };

/** Parse a template instruction header with the same expression grammar used by the language. */
export function parseEditorInstruction(source: string, offset = 0): { expression?: Expression; nameRange?: {from: number; to: number} } {
  const start = source.search(/\S/);
  if (start < 0) return {};
  const name = /^[A-Za-z_][\w-]*/.exec(source.slice(start))?.[0];
  if (!name) return {};
  const nameRange = { from: offset + start, to: offset + start + name.length };
  const code = source.trimEnd();
  const candidate = /^(?:foreach|if|while|repeat|switch)$/.test(name) && code.endsWith(")")
    ? `${code} {}` : code.trim() === name ? `${code}()` : code;
  return { expression: parseExpression(candidate, offset).value, nameRange };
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
  if (quote) return { reasons: [], cursor, synthetic: false };
  const needsOperand = /(?:[.!,=+*/%?:<>-]|\bof|\bin)$/.test(source.trimEnd());
  const prefix = needsOperand ? "__plate_cursor__" : "";
  const candidate = source + prefix + stack.reverse().join("");
  const parsed = parseExpression(candidate, offset);
  return { expression: parsed.value, reasons: parsed.reasons, cursor, synthetic: Boolean(prefix || stack.length) };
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
    case "switch": return [node.selector, ...node.choices.flatMap(choice => [...(choice.value ? [choice.value] : []), choice.body])];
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
