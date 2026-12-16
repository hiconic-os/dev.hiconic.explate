export type CodeToken = { text: string; kind: "plain" | "marker" | "comment" | "tag" | "string" | "number" | "keyword" | "path" | "call" | "operator" };

const tokenPattern = /#\{[^}]*\}|\$\{|%\{|%\(|#\{|<\/?[A-Za-z][^>]*>|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\b|&&|\|\||==|!=|<=|>=|\|>|[+*/<>!?=|:{}()[\];,-]/g;
const keywords = new Set(["let", "const", "for", "of", "while", "repeat", "if", "else", "switch", "case", "default", "true", "false", "null", "emit"]);

export function highlightCode(source: string): CodeToken[] {
  const result: CodeToken[] = [];
  let end = 0;
  for (const match of source.matchAll(tokenPattern)) {
    const start = match.index ?? 0;
    if (start > end) result.push({ text: source.slice(end, start), kind: "plain" });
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
    result.push({ text, kind });
    end = start + text.length;
  }
  if (end < source.length) result.push({ text: source.slice(end), kind: "plain" });
  return result;
}
