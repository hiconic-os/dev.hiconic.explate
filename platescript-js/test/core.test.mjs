import assert from "node:assert/strict";
import { test } from "node:test";
import { HiconicTypeCatalog, PlateParseTask, PlateEvaluationTask, evaluateExpression, evaluateTemplate, parseExpression,
  parseTemplate, validateExpression } from "../build/index.js";
import { Resource } from "@dev.hiconic/gm_gm-core-api";

const model = new HiconicTypeCatalog({ findType(signature) {
  if (signature === "demo.Order") return {
    getTypeSignature: () => signature, getTypeCode: () => "entityType",
    getProperties: () => [{ getName: () => "name", getType: () => ({ getTypeSignature: () => "string" }) },
      { getName: () => "day", getType: () => ({ getTypeSignature: () => "date" }) }]
  };
  if (signature === "demo.Unit") return { getTypeSignature: () => signature, getTypeCode: () => "enumType",
    getEnumValues: () => [{ name: () => "day" }, { name: () => "hour" }] };
  return undefined;
} });

test("the parser resumes across tiny source slices without losing positions", () => {
  const source = '<p>${input.name + "!"}</p>';
  const task = new PlateParseTask(source);
  let state; let steps = 0;
  do { state = task.step(2); steps++; } while (!state.done);
  assert.ok(steps > 5);
  assert.deepEqual(state.result, parseTemplate(source));
  assert.equal(state.result.value.segments[1].range.from, 3);
});

test("native evaluation escapes HTML and preserves plain text", () => {
  const context = { input: { name: "Ada & Grace" } };
  assert.equal(evaluateTemplate("<p>${input.name}</p>", context, "html").value, "<p>Ada &amp; Grace</p>");
  assert.equal(evaluateTemplate("Hello ${input.name}", context).value, "Hello Ada & Grace");
});

test("model reflection drives property and qualified enum validation", () => {
  assert.deepEqual(validateExpression(parseExpression("input.name").value, "demo.Order", model), []);
  assert.match(validateExpression(parseExpression("input.missing").value, "demo.Order", model)[0].text, /Unknown property/);
  assert.match(validateExpression(parseExpression("demo.Unit::days").value, "demo.Order", model)[0].text, /Unknown constant/);
});

test("the live hiconic.js collection wrapper exposes reflected properties", () => {
  const signature = Resource.getTypeSignature();
  const actual = new HiconicTypeCatalog({ findType: name => name === signature ? Resource : undefined });
  assert.equal(actual.resolve(signature).properties.name, "string");
  assert.equal(actual.resolve(signature).properties.created, "date");
  assert.deepEqual(validateExpression(parseExpression("input.name").value, signature, actual), []);
});

test("modeled temporal projection preserves its entity type", () => {
  const type = { create: () => ({ value: new Date(0), entityType: () => type }) };
  const original = type.create(); original.value = new Date("2026-07-10T00:00:00Z");
  const result = evaluateExpression(parseExpression("input.day + TimeSpan{5, ::day}").value, { input: { day: original } });
  assert.equal(result.reasons.length, 0);
  assert.equal(result.value.entityType(), type);
  assert.equal(result.value.value.toISOString(), "2026-07-15T00:00:00.000Z");
});

test("missing temporal unit is a precise local reason", () => {
  const source = "${input.day + TimeSpan{5}}";
  const parsed = parseTemplate(source);
  assert.equal(parsed.reasons.length, 0);
  const evaluation = evaluateTemplate(parsed.value, { input: { day: new Date("2026-07-10T00:00:00Z") } });
  assert.match(evaluation.reasons[0].text, /requires a unit/);
});

test("date arithmetic and member calls preserve their receiver", () => {
  const context = { input: { day: new Date("2026-07-10T00:00:00Z") }, zone: "UTC" };
  const result = evaluateTemplate('${(input.day + TimeSpan{5, ::day}).format("dd.MM.yyyy")}', context);
  assert.equal(result.value, "15.07.2026");
});

test("modelled functions can be implemented in PlateScript itself", () => {
  const context = { input: { name: "Ada" }, functions: [{ name: "greet", parameters: ["person"],
    resultType: "string", source: '"Hello " + person' }] };
  assert.equal(evaluateTemplate("${greet(input.name)}", context).value, "Hello Ada");
});

test("source declarations persist across template segments and bind members and operators", () => {
  assert.equal(evaluateTemplate('%{ function greet(name: string): string { name + "!"; } }${greet("Ada")}', {}).value, "Ada!");
  assert.equal(evaluateTemplate('%{ function decorate(this: string, suffix: string): string { this + suffix; } }'
    + '${"Ada".decorate("!")}', {}).value, "Ada!");
  assert.equal(evaluateTemplate('%{ operator +(this: integer, other: integer): integer { this * other; } }${2 + 3}', {}).value, "6");
  assert.equal(evaluateTemplate('%{ operator [](this: demo.Person, key: string): string { this.name; } }'
    + '${input["name"]}', { input: { __plateType: "demo.Person", name: "Ada" } }).value, "Ada");
  assert.match(evaluateTemplate('%{ function greet(name: string): string { name; } }${greet(2)}', {}).reasons[0].text,
    /expects string/);
  assert.match(evaluateTemplate('%{ function wrong(): string { 3; } }${wrong()}', {}).reasons[0].text,
    /must return string/);
  assert.equal(evaluateTemplate('%{ function first(value: string): string { value; }; '
    + 'function second(value: string): string { first(value); } }${second("Ada")}', {}).value, "Ada");
  assert.equal(evaluateTemplate('${{ function local(value: string): string { value; }; local("yes"); }}', {}).value, "yes");
  assert.match(evaluateTemplate('${{ function local(value: string): string { value; }; local("yes"); }}'
    + '${local("no")}', {}).reasons[0].text, /Unknown PlateScript function/);
});

test("one PlateScript body serves member calls and operator spelling", () => {
  const context = { input: { name: "Ada" }, functions: [{ name: "decorate", receiverType: "string",
    parameters: ["suffix"], operator: "+", source: 'input.receiver + input.suffix + "!"' }] };
  assert.equal(evaluateTemplate("${input.name.decorate(\"?\")}", context).value, "Ada?!");
  assert.equal(evaluateTemplate("${input.name + \"?\"}", context).value, "Ada?!");
});

test("the Java and TypeScript member fixture use the same source and input shape", () => {
  const person = { __plateType: "demo.Person", name: "Ada" };
  const functions = [{ name: "name", receiverType: "demo.Person", parameters: [],
    source: '"person:" + input.receiver.name' }];
  assert.equal(evaluateTemplate("${input.name()}", { input: person, functions }).value, "person:Ada");
});

test("a modeled index operator uses the same invocation shape", () => {
  const context = { input: { person: { name: "Ada" } }, functions: [{ name: "read", receiverType: "demo.Person",
    parameters: ["key"], operator: "[]", source: "input.receiver[input.key]" }] };
  context.input.person.__plateType = "demo.Person";
  assert.equal(evaluateTemplate('${input.person["name"]}', context).value, "Ada");
});

test("a source-defined instruction can emit from a silent template expression", () => {
  const context = { input: { name: "Ada" }, functions: [{ name: "announce", parameters: ["value"],
    source: "emit(input.value)" }] };
  assert.equal(evaluateTemplate("Before %{announce(input.name)}after", context).value, "Before Adaafter");
  assert.match(evaluateExpression(parseExpression('emit("x")').value, context).reasons[0].text, /output sink/);
});

test("modeled expression content takes precedence over source for functions and members", () => {
  const content = parseExpression('"Hello " + input.person').value;
  const memberContent = parseExpression('input.receiver + "!"').value;
  const context = { input: { name: "Ada" }, functions: [
    { name: "greet", parameters: ["person"], source: "invalid source", content },
    { name: "excited", receiverType: "string", parameters: [], source: "invalid source", content: memberContent }
  ] };
  assert.equal(evaluateTemplate("${greet(input.name)} ${input.name.excited()}", context).value, "Hello Ada Ada!");
});

test("modeled template content acts as an instruction body without parsing it at invocation", () => {
  const content = parseTemplate("<strong>${input.value}</strong>").value;
  const context = { input: { name: "Ada" }, functions: [{ name: "show", kind: "instruction", parameters: ["value"], content }] };
  assert.equal(evaluateTemplate("<p>%{show(input.name)}</p>", context, "html").value, "<p><strong>Ada</strong></p>");
  assert.match(evaluateTemplate("${show(input.name)}", { ...context,
    functions: [{ name: "show", parameters: ["value"], content }] }).reasons[0].text, /instruction bodies/);
});

test("evaluation can resume by segment budget", () => {
  const parsed = parseTemplate("A${input.name}B${input.name}C").value;
  const task = new PlateEvaluationTask(parsed, { input: { name: "!" } });
  assert.equal(task.step(1).done, false);
  let result; do result = task.step(1); while (!result.done);
  assert.equal(result.result.value, "A!B!C");
});

test("unsupported structural instructions fail explicitly", () => {
  assert.match(parseTemplate("%(forEach(const x in input.items))").reasons[0].text, /structural/);
});
