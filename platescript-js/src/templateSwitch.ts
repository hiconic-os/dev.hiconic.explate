import type { PlateResult, PlateSegment } from "./index.js";

export type TemplateSwitchClause = { kind: "case" | "when" | "default"; expression?: string;
  expressionFrom?: number; from: number; to: number };
export type TemplateSwitchPlan = { selector: string; selectorFrom: number; clauses: TemplateSwitchClause[]; end: number };

/** Locate template switch clauses without interpreting nested instruction blocks as clauses. */
export function scanTemplateSwitch(segments: PlateSegment[], start: number, limit: number):
    PlateResult<TemplateSwitchPlan> | undefined {
  const header = segments[start];
  if (header.kind !== "instruction") return;
  const match = /^switch\s*\(([\s\S]*)\)$/.exec(header.source);
  if (!match) return;
  const selector = match[1].trim();
  const selectorFrom = header.range.from + 2 + header.source.indexOf(selector);
  const clauses: TemplateSwitchClause[] = [];
  let nesting = 0, end = -1;
  for (let index = start + 1; index < limit; index++) {
    const segment = segments[index];
    if (segment.kind !== "instruction") continue;
    const source = segment.source;
    if (/^(?:foreach|if|repeat|while|switch)\s*\(/.test(source)) { nesting++; continue; }
    if (source === "end") {
      if (nesting) { nesting--; continue; }
      end = index; break;
    }
    if (nesting) continue;
    const clause = /^(case|when)\s*\(([\s\S]*)\)$/.exec(source);
    const kind = source === "default" || source === "default()" ? "default" : clause?.[1];
    if (kind !== "case" && kind !== "when" && kind !== "default") {
      if (/^(?:case|when|default)\b/.test(source))
        return { reasons: [{ type: "ParseError", text: `Invalid switch clause '${source}'`, range: segment.range }] };
      continue;
    }
    if (clauses.length) clauses[clauses.length - 1].to = index;
    const expression = clause?.[2].trim();
    clauses.push({ kind, ...(expression === undefined ? {} : { expression,
      expressionFrom: segment.range.from + 2 + source.indexOf(expression) }), from: index + 1, to: limit });
  }
  if (end < 0) return { reasons: [{ type: "ParseError", text: "Missing %(end) for switch", range: header.range }] };
  if (!clauses.length) return { reasons: [{ type: "ParseError", text: "switch needs a case, when, or default clause", range: header.range }] };
  if (clauses.filter(clause => clause.kind === "default").length > 1)
    return { reasons: [{ type: "ParseError", text: "switch has more than one default clause", range: header.range }] };
  clauses[clauses.length - 1].to = end;
  return { value: { selector, selectorFrom, clauses, end }, reasons: [] };
}
