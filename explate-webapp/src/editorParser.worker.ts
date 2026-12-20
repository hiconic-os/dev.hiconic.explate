import { parseEditorExpression, parseEditorInstruction, parseExpression, type Expression } from "@dev.hiconic/platescript";
import { templateRanges } from "./templateSyntax";

type ParsedRange = { from: number; to: number; expression: Expression; instructionName?: {from: number; to: number} };
type Request = { id: number; kind: "links" | "completion" | "cancel"; source: string; offset?: number };

// Work on one template expression per turn. A newer editor revision cancels
// the current parse while keeping the worker available for its next request.
let activeId = 0;
self.onmessage = (event: MessageEvent<Request>) => {
  const { id, kind, source, offset = 0 } = event.data;
  if (kind === "cancel") { activeId = 0; return; }
  activeId = id;
  if (kind === "completion") {
    try { self.postMessage({ id, expression: parseEditorExpression(source, offset).expression }); }
    catch { self.postMessage({ id }); }
    return;
  }
  const ranges = templateRanges(source);
  const parsed: ParsedRange[] = [];
  let next = 0;
  const step = () => {
    if (activeId !== id) return;
    const deadline = performance.now() + 6;
    while (next < ranges.length && performance.now() < deadline) {
      const range = ranges[next++];
      let expression: Expression | undefined;
      let instructionName: {from: number; to: number} | undefined;
      try {
        const code = source.slice(range.from, range.to);
        if (range.opening === "%(") {
          const parsed = parseEditorInstruction(code, range.from);
          expression = parsed.expression; instructionName = parsed.nameRange;
        } else expression = parseExpression(code, range.from).value ?? parseEditorExpression(code, range.from).expression;
      }
      catch { /* An incomplete editor expression must not stop navigation elsewhere. */ }
      if (expression) parsed.push({ from: range.from, to: range.to, expression, instructionName });
    }
    if (next < ranges.length) setTimeout(step, 0);
    else if (activeId === id) self.postMessage({ id, parsed });
  };
  step();
};
