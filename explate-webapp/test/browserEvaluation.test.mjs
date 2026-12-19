import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const bundle = await build({ entryPoints: [new URL("../src/browserEvaluation.ts", import.meta.url).pathname],
  bundle: true, format: "esm", platform: "node", write: false });
const { evaluateInBrowser, exampleInput } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

const useCase = { inputType: "demo.Order", exampleInput: JSON.stringify({ _type: "demo.Order", name: "Ada & Grace",
  created: "2026-12-19T10:30:00Z" }), defaultLocale: "en", defaultZoneId: "UTC" };
const types = [{ signature: "demo.Order", kind: "entity", properties: [
  { name: "name", typeSignature: "string" }, { name: "created", typeSignature: "date" }
], enumConstants: [] }];

test("the Explate browser adapter evaluates catalog examples without a service call", () => {
  assert.equal(evaluateInBrowser("<p>${input.name}</p>", useCase, types).html, "<p>Ada &amp; Grace</p>");
  assert.equal(evaluateInBrowser("<p>${map(list<integer>[1, 2], item, item + 1).size()}</p>", useCase, types).html, "<p>2</p>");
  assert.ok(exampleInput(useCase.exampleInput).created instanceof Date);
  const graph = exampleInput(JSON.stringify({ _type: "demo.Order", _id: 1,
    customer: { _type: "demo.Customer", _id: 2, name: "Ada" }, owner: { _ref: 2 } }));
  assert.equal(graph.owner, graph.customer);
});

test("the browser adapter preserves modeled temporal values during date arithmetic", () => {
  const temporalCase = { ...useCase, exampleInput: JSON.stringify({ _type: "demo.Order",
    birth: { _type: "dev.hiconic.temporal.model.LocalDate", value: "1982-04-17T00:00:00Z" } }) };
  const html = evaluateInBrowser('<p>${(input.birth + TimeSpan{5, ::day}).format("dd.MM.yyyy")}</p>',
    temporalCase, [{ ...types[0], properties: [{ name: "birth", typeSignature: "dev.hiconic.temporal.model.LocalDate" }] }]);
  assert.equal(html.html, "<p>22.04.1982</p>");
  const direct = evaluateInBrowser("<p>${input.birth}</p>", { ...temporalCase, defaultLocale: "de-DE" },
    [{ ...types[0], properties: [{ name: "birth", typeSignature: "dev.hiconic.temporal.model.LocalDate" }] }]);
  assert.equal(direct.html, "<p>17.04.1982</p>");
});

test("browser validation returns source ranges for editor diagnostics", () => {
  const source = "<p>${input.missing}</p>";
  const result = evaluateInBrowser(source, useCase, types, true);
  assert.match(result.reason, /Unknown property/);
  assert.equal(result.diagnostics[0].from, source.indexOf("input.missing"));
});

test("structural instructions report their current browser limitation", () => {
  const result = evaluateInBrowser("%(forEach(const item in input.items))", useCase, types);
  assert.match(result.reason, /structural/i);
});
