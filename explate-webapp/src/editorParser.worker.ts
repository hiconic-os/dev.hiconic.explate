import { parseEditorExpression, parseExpression, type Expression } from "@dev.hiconic/platescript";
import { templateRanges } from "./templateSyntax";

type ParsedRange = { from: number; to: number; expression: Expression };
type Request = { id: number; kind: "links" | "completion"; source: string; offset?: number };

// Work on one template expression per turn. The worker can be terminated when
// a newer editor revision supersedes the request, even during a long parse.
self.onmessage = (event: MessageEvent<Request>) => {
  const { id, kind, source, offset = 0 } = event.data;
  if (kind === "completion") {
    try { self.postMessage({ id, expression: parseEditorExpression(source, offset).expression }); }
    catch { self.postMessage({ id }); }
    return;
  }
  const ranges = templateRanges(source).filter(range => range.opening !== "%(");
  const parsed: ParsedRange[] = [];
  let next = 0;
  const step = () => {
    const deadline = performance.now() + 6;
    while (next < ranges.length && performance.now() < deadline) {
      const range = ranges[next++];
      let expression: Expression | undefined;
      try { expression = parseExpression(source.slice(range.from, range.to), range.from).value; }
      catch { /* An incomplete editor expression must not stop navigation elsewhere. */ }
      if (expression) parsed.push({ from: range.from, to: range.to, expression });
    }
    if (next < ranges.length) setTimeout(step, 0);
    else self.postMessage({ id, parsed });
  };
  step();
};
