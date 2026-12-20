export type ReasonDiagnostic = { from: number; to: number; message: string };

/** Prefer a precise child reason over an enclosing summary of the same error. */
export function collectDiagnostics(reason: any): ReasonDiagnostic[] {
  const found: (ReasonDiagnostic & { depth: number })[] = [];
  function visit(item: any, depth: number) {
    if (!item) return;
    if (typeof item.startOffset === "number" && typeof item.endOffset === "number" &&
        item.startOffset >= 0 && item.endOffset > item.startOffset)
      found.push({ from: item.startOffset, to: item.endOffset, message: item.text ?? "Template parse error", depth });
    for (const child of item.reasons ?? []) visit(child, depth + 1);
  }
  visit(reason, 0);
  return found.filter((outer, index) => !found.some((inner, other) => other !== index &&
    outer.from <= inner.from && outer.to >= inner.to &&
    (outer.from < inner.from || outer.to > inner.to || outer.depth < inner.depth)))
    .map(({ from, to, message }) => ({ from, to, message }));
}
