import assert from "node:assert/strict";
import test from "node:test";
import { collectDiagnostics } from "../src/reasonDiagnostics.ts";

test("the editor marks the specific error instead of its enclosing reason", () => {
  const reason = { startOffset: 0, endOffset: 70, text: "Could not parse template", reasons: [
    { startOffset: 50, endOffset: 51, text: "Unexpected character '$'" },
  ] };
  assert.deepEqual(collectDiagnostics(reason), [
    { from: 50, to: 51, message: "Unexpected character '$'" },
  ]);
});

test("independent precise errors remain visible", () => {
  const reason = { reasons: [
    { startOffset: 4, endOffset: 5, text: "First" },
    { startOffset: 20, endOffset: 21, text: "Second" },
  ] };
  assert.deepEqual(collectDiagnostics(reason).map(item => item.from), [4, 20]);
});
