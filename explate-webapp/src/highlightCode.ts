import { parseEditorExpression, parseEditorInstruction, parseExpression, syntaxIndex, type SyntaxRole } from "@dev.hiconic/platescript";
import { templateRanges } from "./templateSyntax";

export type CodeToken = { text: string; kind: "plain" | "marker" | "comment" | "tag" | "string" | "number" | "keyword" | "path" | "call" | "operator" | "type" | "enum" | "argument" };

const tokenPattern = /#\{[^}]*\}|\$\{|%\{|%\(|#\{|<\/?[A-Za-z][^>]*>|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\b|&&|\|\||==|!=|<=|>=|\|>|[+*/<>!?=|:{}()[\];,-]/g;
const keywords = new Set(["let", "const", "for", "of", "while", "repeat", "if", "else", "switch", "case", "default", "true", "false", "null", "emit"]);

export function highlightCode(source: string): CodeToken[] {
  const kinds: CodeToken["kind"][] = Array.from({ length: source.length }, () => "plain");
  for (const match of source.matchAll(tokenPattern)) {
    const start = match.index ?? 0;
    const text = match[0];
    const kind: CodeToken["kind"] = text.startsWith("#{") && text.endsWith("}") ? "comment"
      : ["${", "%{", "%(", "#{"].includes(text) ? "marker"
      : /^<\/?[A-Za-z]/.test(text) && text.endsWith(">") ? "tag"
      : text.startsWith('"') || text.startsWith("'") ? "string"
      : /^\d/.test(text) ? "number"
      : keywords.has(text) ? "keyword"
      : text.includes(".") ? "path"
      : /^[A-Za-z_$]/.test(text) ? /^\s*\(/.test(source.slice(start + text.length)) ? "call" : "plain"
      : "operator";
    kinds.fill(kind, start, start + text.length);
  }
  const roleKind: Record<SyntaxRole, CodeToken["kind"]> = {
    keyword: "keyword", instruction: "call", declaration: "path", variable: "path", property: "path",
    function: "call", member: "call", operator: "operator", type: "type", enum: "enum",
    string: "string", number: "number", boolean: "keyword", null: "keyword", argument: "argument"
  };
  for (const range of templateRanges(source)) {
    const header = range.opening === "%(" ? parseEditorInstruction(source.slice(range.from, range.to), range.from) : undefined;
    const code = source.slice(range.from, range.to);
    const expression = header?.expression ?? (range.opening === "%(" ? undefined
      : parseExpression(code, range.from).value ?? parseEditorExpression(code, range.from).expression);
    if (!expression) continue;
    kinds.fill("plain", range.from, range.to);
    for (const span of syntaxIndex(expression))
      if (span.range.from >= range.from && span.range.to <= range.to)
        kinds.fill(header?.nameRange?.from === span.range.from && header?.nameRange?.to === span.range.to
          ? "call" : roleKind[span.role], span.range.from, span.range.to);
  }
  const result: CodeToken[] = [];
  for (let from = 0; from < source.length;) {
    let to = from + 1;
    while (to < source.length && kinds[to] === kinds[from]) to++;
    result.push({ text: source.slice(from, to), kind: kinds[from] });
    from = to;
  }
  return result;
}
