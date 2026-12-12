import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { functionReferences, templateRanges } from "../src/templateSyntax.ts";

const navigationBundle = await build({ entryPoints: [new URL("../src/templateNavigation.ts", import.meta.url).pathname],
  bundle: true, format: "esm", platform: "node", write: false });
const navigation = await import(`data:text/javascript;base64,${Buffer.from(navigationBundle.outputFiles[0].text).toString("base64")}`);

const functions = [
  { name: "for-each", kind: "instruction", typeSignature: "instruction.ForEach" },
  { name: "if", kind: "instruction", typeSignature: "instruction.If" },
  { name: "format-number", kind: "function", typeSignature: "function.FormatNumber" },
  { name: "add", kind: "function", typeSignature: "function.Add" }
];

function links(source) {
  return functionReferences(source, functions).map(({ from, to, signature }) =>
    [source.slice(from, to), signature]);
}

test("links nested functions and block instructions at their exact source positions", () => {
  const source = '%(for-each input.lines line)\n${(format-number (add line.quantity 1) "#,##0.00")}\n%(if line.active)';
  assert.deepEqual(links(source), [
    ["for-each", "instruction.ForEach"],
    ["format-number", "function.FormatNumber"],
    ["add", "function.Add"],
    ["if", "instruction.If"]
  ]);
});

test("ignores quoted text, comments, escaped markers and ordinary HTML", () => {
  const source = '\\%(if input.active) #{%(for-each input.lines line)} <p>(add)</p> ${"(add)"} ${ (add 1 2) }';
  assert.deepEqual(links(source), [["add", "function.Add"]]);
});

test("keeps nested braces and parentheses inside their enclosing markers", () => {
  const source = '${(add {value: (add 1 2)} 3)} %(if [(add 4 5)])';
  assert.deepEqual(links(source), [
    ["add", "function.Add"], ["add", "function.Add"],
    ["if", "instruction.If"], ["add", "function.Add"]
  ]);
  assert.equal(templateRanges(source).length, 2);
});

test("unfinished editor input stays scannable", () => {
  const source = "${(add input.quantity";
  assert.deepEqual(links(source), [["add", "function.Add"]]);
});

test("positions remain correct after supplementary Unicode characters", () => {
  const source = '${(add "✨😀" (add 1 2))}';
  const references = functionReferences(source, functions);
  assert.equal(references.length, 2);
  assert.equal(references[1].from, source.lastIndexOf("add"));
});

test("visible scaffold directives preserve loop bindings for links and completion", async () => {
  const source = '<ul><li>%(for-each input.lines line promote: (ListItem scaffold: true))</li>'
    + '<li>${line.product}</li><li>${line.}</li><li>%(end)</li></ul>';
  const link = navigation.linksIn(source, []).find(item => source.slice(item.from, item.to) === "product");
  assert.equal(link?.path, "input.lines.product");
  const position = source.indexOf("line.}") + "line.".length;
  const result = await navigation.completionAt(source, position, "Order", [
    { signature: "Order", properties: [{ name: "lines", typeSignature: "List<OrderLine>" }] },
    { signature: "OrderLine", properties: [{ name: "product", typeSignature: "string" }] }
  ], []);
  assert.equal(result?.options.find(item => item.label === "product")?.type, "property");
});
