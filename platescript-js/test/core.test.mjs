import assert from "node:assert/strict";
import { test } from "node:test";
import { HiconicTypeCatalog, PlateParseTask, PlateEvaluationTask, evaluateExpression, evaluateTemplate, evaluateTemplateAsync, parseExpression,
  parseTemplate, parseEditorExpression, parseEditorInstruction, smallestExpressionAt, syntaxIndex, validateExpression } from "../build/index.js";
import { Resource } from "@dev.hiconic/gm_gm-core-api";
import { parseForeachInstruction } from "../build/foreachSyntax.js";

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

test("binding parser handles typed declarations and long malformed input", () => {
  const parsed = parseExpression("const amount: integer = 3");
  assert.deepEqual(parsed.reasons, []);
  assert.equal(parsed.value.kind, "bind");
  assert.equal(parsed.value.typeName, "integer");
  assert.ok(syntaxIndex(parsed.value).some(span => span.role === "type"));
  assert.ok(parseExpression("let A:" + "\t".repeat(10_000) + "!").reasons.length > 0);
});

test("modulo has the same operator precedence and named form as Java", () => {
  for (const source of ["2 + 11 % 6", "2 + modulo(11, 6)"]) {
    const parsed = parseExpression(source);
    assert.deepEqual(parsed.reasons, []);
    assert.equal(evaluateExpression(parsed.value, { input: null }).value, 7);
  }
  assert.match(evaluateExpression(parseExpression("11 % 0").value, { input: null }).reasons[0].text, /Division by zero/);
});

test("the standalone Java kernel fixture has the same PlateScript result in TypeScript", async () => {
  for (const [source, expected] of [
    ["let n = 0; repeat(3) { n = n + 1; }; n", 3],
    ["let n = 0; switch (2) { case 1: n = 1; case 2: n = 2; default: n = 3; }; n", 2],
    ["let n = 0; switch (2) { case 1: n = 1; }; n", 0]
  ]) {
    const expression = parseExpression(`{${source}}`);
    assert.equal(expression.reasons.length, 0);
    assert.equal(evaluateExpression(expression.value, { input: null }).value, expected);
    assert.equal((await evaluateTemplateAsync('${{' + source + '}}', { input: null })).value, String(expected));
  }
});

test("the parser resumes across tiny source slices without losing positions", () => {
  const source = '<p>${input.name + "!"}</p>';
  const task = new PlateParseTask(source);
  let state; let steps = 0;
  do { state = task.step(2); steps++; } while (!state.done);
  assert.ok(steps > 5);
  assert.deepEqual(state.result, parseTemplate(source));
  assert.equal(state.result.value.segments[1].range.from, 3);
});

test("editor parsing preserves receiver structure while the caret expression is unfinished", () => {
  const source = "(input.date + TimeSpan{5, ::day}).for";
  const parsed = parseEditorExpression(source);
  assert.deepEqual(parsed.reasons, []);
  const selected = smallestExpressionAt(parsed.expression, source.length);
  assert.equal(selected.kind, "property");
  assert.equal(selected.name, "for");
  assert.equal(selected.receiver.kind, "binary");
  assert.equal(parsed.state, "complete"); // A partial member name is valid syntax until more characters arrive.
});

test("editor parsing keeps incomplete strings distinct from executable expressions", () => {
  const parsed = parseEditorExpression('input.name + "unfinished');
  assert.equal(parsed.state, "incomplete");
  assert.equal(parsed.expression.kind, "binary");
  assert.equal(parseExpression('input.name + "unfinished').value, undefined);
});

test("editor recovers later statements after a local syntax error", () => {
  const source = '{ input.name; input.; input.day }';
  const parsed = parseEditorExpression(source);
  assert.equal(parsed.state, "invalid");
  assert.equal(parsed.expression.kind, "block");
  assert.deepEqual(parsed.expression.expressions.map(expression => source.slice(expression.range.from, expression.range.to)),
    ["input.name", "input.day"]);
  assert.ok(syntaxIndex(parsed.expression).some(span => span.role === "property"
    && source.slice(span.range.from, span.range.to) === "day"));
  assert.ok(parsed.reasons.length);
});

test("editor resumes after a damaged control body at its closing brace", () => {
  const source = "if (true) { input.; } input.day";
  const parsed = parseEditorExpression(source);
  assert.equal(parsed.state, "invalid");
  assert.equal(parsed.expression.kind, "block");
  assert.deepEqual(parsed.expression.expressions.map(expression => source.slice(expression.range.from, expression.range.to)),
    ["input.day"]);
});

test("parser syntax positions distinguish code from identical text inside strings", () => {
  const source = 'foreach (const line of input.lines) { line.product + "line.product + foreach"; }';
  const parsed = parseExpression(source);
  assert.deepEqual(parsed.reasons, []);
  const spans = syntaxIndex(parsed.value).map(span => ({ role: span.role,
    text: source.slice(span.range.from, span.range.to) }));
  assert.ok(spans.some(span => span.role === "keyword" && span.text === "foreach"));
  assert.ok(spans.some(span => span.role === "declaration" && span.text === "line"));
  assert.ok(spans.some(span => span.role === "property" && span.text === "product"));
  assert.equal(spans.filter(span => span.role === "operator" && span.text === "+").length, 1);
  assert.ok(spans.some(span => span.role === "string" && span.text === '"line.product + foreach"'));
});

test("template instruction headers expose their modeled name and expression positions", () => {
  const source = "foreach (const line of input.lines)";
  const parsed = parseEditorInstruction(source, 12);
  assert.equal(parsed.expression?.kind, "forEach");
  assert.deepEqual(parsed.nameRange, { from: 12, to: 19 });
  const spans = syntaxIndex(parsed.expression).filter(span => span.range.to <= source.length + 12);
  assert.ok(spans.some(span => span.role === "declaration" && source.slice(span.range.from - 12, span.range.to - 12) === "line"));
});

test("map foreach binds key and value in language and template syntax", async () => {
  const prices = new Map([["book", 12], ["pen", 3]]);
  const body = 'foreach (const key, const value of input.prices) { emit(key + ":" + value + ";"); }';
  const parsed = parseExpression(body);
  assert.deepEqual(parsed.reasons, []);
  assert.equal(parsed.value.kind, "forEach");
  assert.equal(parsed.value.valueName, "value");
  assert.deepEqual(syntaxIndex(parsed.value).filter(span => span.role === "declaration")
    .map(span => body.slice(span.range.from, span.range.to)), ["key", "value"]);
  const context = { input: { prices } };
  assert.equal(evaluateTemplate(`%{ ${body} }`, context).value, "book:12;pen:3;");
  assert.equal((await evaluateTemplateAsync(`%{ ${body} }`, context)).value, "book:12;pen:3;");
  const instruction = '%(foreach (const key, const value of input.prices))${key}:${value};%(end)';
  assert.equal(evaluateTemplate(instruction, context).value, "book:12;pen:3;");
  assert.equal((await evaluateTemplateAsync(instruction, context)).value, "book:12;pen:3;");
  assert.match(evaluateTemplate('%(foreach (const item of input.prices))${item}%(end)', context).reasons[0].text,
    /key and value bindings/);
  assert.match(evaluateTemplate('%(foreach (const key, const value of input.values))${key}%(end)',
    { input: { values: [1, 2] } }).reasons[0].text, /requires a map/);
});

test("unfinished template control headers retain their binding and source positions", () => {
  const source = "foreach (const line of input.lines";
  const parsed = parseEditorInstruction(source);
  assert.equal(parsed.expression?.kind, "forEach");
  const spans = syntaxIndex(parsed.expression).filter(span => span.range.to <= source.length);
  assert.ok(spans.some(span => span.role === "declaration"
    && source.slice(span.range.from, span.range.to) === "line"));
  assert.ok(spans.some(span => span.role === "property"
    && source.slice(span.range.from, span.range.to) === "lines"));
});

test("native evaluation escapes HTML and preserves plain text", () => {
  const context = { input: { name: "Ada & Grace" } };
  assert.equal(evaluateTemplate("<p>${input.name}</p>", context, "html").value, "<p>Ada &amp; Grace</p>");
  assert.equal(evaluateTemplate("Hello ${input.name}", context).value, "Hello Ada & Grace");
});

test("explicit escaping members produce typed safe output without double escaping", () => {
  const context = { input: { text: `<a title="x&y">'` } };
  assert.equal(evaluateTemplate('<p>${input.text.htmlEsc()}</p>', context, "html").value,
    '<p>&lt;a title=&quot;x&amp;y&quot;&gt;&#39;</p>');
  assert.equal(evaluateTemplate('${input.text.urlEsc()}', context).value,
    '%3Ca%20title%3D%22x%26y%22%3E%27');
  assert.equal(evaluateTemplate('${"<".jsStrEsc()}', context).value, '\\u003C');
  assert.equal(evaluateTemplate('${"<".jsonEsc()}', context).value, '<');
});

test("number format member uses locale and rejects unsupported DecimalFormat patterns", () => {
  assert.equal(evaluateTemplate('${input.amount.format("#,##0.00", "de-DE")}', { input: { amount: 1234.5 } }).value,
    '1.234,50');
  assert.match(evaluateTemplate('${input.amount.format("0.###E0")}', { input: { amount: 12 } }).reasons[0].text,
    /Unsupported number format pattern/);
});

test("standard collection members mutate and read the same values as their Java counterparts", () => {
  const values = ["Ada", "Grace"];
  assert.equal(evaluateTemplate('${input.values.get(1)}', { input: { values } }).value, "Grace");
  assert.equal(evaluateTemplate('${input.values.contains("Ada")}', { input: { values } }).value, "true");
  assert.equal(evaluateTemplate('%{ input.values.insert(1, "Lin"); input.values.set(0, "A"); }${input.values.get(1)}',
    { input: { values } }).value, "Lin");
  assert.deepEqual(values, ["A", "Lin", "Grace"]);
  assert.match(evaluateTemplate('${input.values.get(10)}', { input: { values } }).reasons[0].text, /out of bounds/);
  assert.match(evaluateTemplate('${input.values[10]}', { input: { values } }).reasons[0].text, /out of bounds/);
  const keys = new Map([["name", "Ada"]]);
  assert.equal(evaluateTemplate('${input.keys.containsKey("name")}', { input: { keys } }).value, "true");
  assert.equal(evaluateTemplate('%{ input.keys.put("name", "Grace"); }${input.keys.get("name")}',
    { input: { keys } }).value, "Grace");
});

test("Date subtraction yields a millisecond TimeSpan and exact shifts keep the temporal type", () => {
  const day = new Date("2026-01-02T00:00:00Z");
  const previous = new Date("2026-01-01T00:00:00Z");
  assert.equal(evaluateTemplate('${(input.day - input.previous).value}', { input: { day, previous } }).value, "86,400,000");
  assert.equal(evaluateTemplate('${input.day + TimeSpan{1, ::day}}', { input: { day } }).value, "2026-01-03");
  assert.match(evaluateTemplate('${input.day + TimeSpan{1, ::microSecond}}', { input: { day } }).reasons[0].text,
    /millisecond-precision/);
});

test("calendar members follow month ends and the selected zone's daylight-saving time", () => {
  const monthEnd = new Date("2026-01-31T12:00:00Z");
  assert.equal(evaluateTemplate('${input.day.plusCalendar(DateOffset{1, ::month}, "UTC")}',
    { input: { day: monthEnd } }).value, "2026-02-28");
  const spring = new Date("2026-03-28T11:00:00Z");
  assert.equal(evaluateTemplate('${input.day.plusCalendar(DateOffset{1, ::day}, "Europe/Berlin").format("yyyy-MM-dd HH:mm", "de-DE", "Europe/Berlin")}',
    { input: { day: spring } }).value, "2026-03-29 12:00");
});

test("modern map groups its body and accepts a typed list literal", () => {
  const source = "<p>${map(list<integer>[1, 2], item, item + 1).size()}</p>";
  const parsed = parseTemplate(source);
  assert.deepEqual(parsed.reasons, []);
  assert.deepEqual(validateExpression(parsed.value.segments[1].expression, "demo.Order", model), []);
  assert.equal(evaluateTemplate(source, { input: null }).value, "<p>2</p>");
});

test("model reflection drives property and qualified enum validation", () => {
  assert.deepEqual(validateExpression(parseExpression("input.name").value, "demo.Order", model), []);
  assert.match(validateExpression(parseExpression("input.missing").value, "demo.Order", model)[0].text, /Unknown property/);
  assert.match(validateExpression(parseExpression("demo.Unit::days").value, "demo.Order", model)[0].text, /Unknown constant/);
});

test("model validation visits nested control flow and declared function bodies", () => {
  const definition = parseExpression('function inspect(value: demo.Order): string { '
    + 'if (true) { let found = value.missing; }; value.name; }');
  assert.deepEqual(definition.reasons, []);
  assert.match(validateExpression(definition.value, "demo.Order", model)[0].text, /Unknown property 'missing'/);
  const loop = parseExpression('function inspect(values: list<demo.Order>): string { '
    + 'foreach (const value of values) { value.missing; }; "done"; }');
  assert.deepEqual(loop.reasons, []);
  assert.match(validateExpression(loop.value, "demo.Order", model)[0].text, /Unknown property 'missing'/);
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

test("declared function bodies share Java control flow and lexical assignment semantics", () => {
  const evaluate = (definition, input = null) => evaluateTemplate(`%{ ${definition} }${"${run(input)}"}`, { input });
  assert.equal(evaluate('function run(value: integer): integer { let sum = value; sum = sum + 2; sum; }', 3).value, "5");
  assert.equal(evaluate('function run(value: integer): string { let result = ""; '
    + 'if (value > 0) { result = "positive"; } else { result = "other"; }; result; }', 3).value, "positive");
  assert.equal(evaluate('function run(values: list<integer>): integer { let sum = 0; '
    + 'foreach (const value of values) { sum = sum + value; }; sum; }', [1, 2, 3]).value, "6");
  assert.equal(evaluateTemplate('%{ function total(): integer { let sum = 0; '
    + 'foreach (const value of input) { sum = sum + value; }; sum; } }${total()}', { input: [1, 2, 3] }).value, "6");
  assert.equal(evaluate('function run(limit: integer): integer { let n = 0; '
    + 'while (n < limit) { n = n + 1; }; n; }', 4).value, "4");
  assert.equal(evaluate('function run(limit: integer): integer { let n = 0; '
    + 'repeat (limit) { n = n + 1; }; n; }', 3).value, "3");
  assert.equal(evaluate('function run(value: integer): string { let result = ""; '
    + 'switch (value) { case 1: result = "one"; case 2: result = "two"; default: result = "other"; }; result; }', 2).value, "two");
});

test("control flow respects const, block lifetime and nearest-loop signals", () => {
  const evaluate = code => evaluateTemplate(`%{ function run(): integer { ${code} } }${"${run()}"}`, { input: null });
  assert.match(evaluate('const n = 1; n = 2; n;').reasons[0].text, /constant/);
  assert.match(evaluate('if (true) { let hidden = 1; }; hidden;').reasons[0].text, /Unknown name/);
  assert.match(evaluate('break(); 1;').reasons[0].text, /requires a loop/);
  assert.match(evaluate('foreach (const item of [1]) { item = 2; }; 1;').reasons[0].text, /constant/);
  assert.equal(evaluate('let n = 0; foreach (let item of [1]) { item = 2; n = item; }; n;').value, "2");
  assert.equal(evaluate('let n = 0; repeat (5) { n = n + 1; if (n == 3) { break(); }; }; n;').value, "3");
  assert.equal(evaluate('let n = 0; let kept = 0; repeat (5) { n = n + 1; '
    + 'if (n < 3) { continue(); }; kept = kept + 1; }; kept;').value, "3");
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

test("structural instructions repeat template content and preserve nested scopes", () => {
  const source = "<ul>%(foreach (const item of input.items))<li>${item.name}</li>%(end)</ul>";
  assert.equal(evaluateTemplate(source, { input: { items: [{ name: "Ada" }, { name: "Lin" }] } }, "html").value,
    "<ul><li>Ada</li><li>Lin</li></ul>");
  assert.equal(evaluateTemplate("%(foreach (const item of input.items))${item}%(empty)none%(end)",
    { input: { items: [] } }).value, "none");
  assert.equal(evaluateTemplate("%(if (input.active))yes%(else)no%(end)", { input: { active: false } }).value, "no");
  assert.equal(evaluateTemplate("%(repeat(3, index))${index}%(end)", { input: null }).value, "012");
  assert.equal(evaluateTemplate("%(let i = 0)%(while(i < 3))${i}%{ i = i + 1; }%(end)", { input: null }).value, "012");
  assert.match(evaluateTemplate("%(foreach (const x of input.items))x", { input: { items: [] } }).reasons[0].text, /Missing/);
});

test("structural foreach promotion keeps the same collection binding in evaluator and editor", () => {
  const header = "foreach (const item of input.items, promote: Row{scaffold: true})";
  assert.deepEqual(parseForeachInstruction(header), { name: "item", collection: "input.items" });
  assert.equal(parseEditorInstruction(header).expression?.kind, "forEach");
  assert.equal(evaluateTemplate(`%(${header})${"${item.name}"}%(end)`,
    { input: { items: [{ name: "Ada" }, { name: "Lin" }] } }).value, "AdaLin");
  assert.equal(parseForeachInstruction("foreach (const item of input.items, promote: Row{scaffold: maybe})"), undefined);
});

test("language repeat index is constant and agrees in direct and asynchronous evaluation", async () => {
  const source = '${let sum = 0; repeat (3, index) { sum = sum + index; }; sum}';
  assert.equal(evaluateTemplate(source, { input: null }).value, "3");
  assert.equal((await evaluateTemplateAsync(source, { input: null })).value, "3");
  assert.equal(evaluateTemplate('${repeat (2, index: n) { emit(n); }}', { input: null }).value, "01");
});

test("language switch when clauses agree in direct and asynchronous evaluation", async () => {
  const source = '%{ switch (2) { when false: emit("wrong"); when input.active: emit("when"); '
    + 'case 2: emit("case"); default: emit("default"); } }';
  assert.equal(evaluateTemplate(source, { input: { active: true } }).value, "when");
  assert.equal((await evaluateTemplateAsync(source, { input: { active: true } })).value, "when");
  assert.equal(evaluateTemplate(source, { input: { active: false } }).value, "case");
  const invalid = '%{ switch (2) { when 1: emit("wrong"); default: emit("other"); } }';
  assert.match(evaluateTemplate(invalid, { input: null }).reasons[0].text, /boolean/);
  assert.match((await evaluateTemplateAsync(invalid, { input: null })).reasons[0].text, /boolean/);
});

test("switch clauses keep exact source positions when expressions repeat", () => {
  const source = 'switch (2) { case 1: emit("x"); case 2: emit("x"); when true: emit("x"); default: emit("x"); }';
  const parsed = parseExpression(source);
  assert.equal(parsed.reasons.length, 0);
  const choices = parsed.value.choices;
  assert.equal(choices[1].value.range.from, source.indexOf("2: emit"));
  assert.equal(choices[2].body.range.from, source.indexOf('emit("x")', source.indexOf("when true")));
  assert.equal(syntaxIndex(parsed.value).filter(span => span.role === "keyword" &&
    ["case", "when", "default"].includes(source.slice(span.range.from, span.range.to))).length, 4);
});

test("template switch handles case, when, default, and nested instructions in both engines", async () => {
  const source = '%(switch(input.value))%(case(1))%(if(true))one%(end)'
    + '%(when(input.active))when%(default)default%(end)';
  for (const [input, expected] of [
    [{ value: 1, active: false }, "one"], [{ value: 2, active: true }, "when"],
    [{ value: 2, active: false }, "default"]
  ]) {
    assert.equal(evaluateTemplate(source, { input }).value, expected);
    assert.equal((await evaluateTemplateAsync(source, { input })).value, expected);
  }
  assert.match(evaluateTemplate('%(switch(2))%(when(1))wrong%(end)', { input: null }).reasons[0].text,
    /boolean/);
});

test("template break and continue reach the nearest loop in both engines", async () => {
  const context = { input: { values: ["a", "b", "c"] } };
  const templates = [
    ['%(foreach (const value of input.values))${value}%(if(value == "b"))%(break())%(end)X%(end)', "aXb"],
    ['%(foreach (const value of input.values))%(if(value == "b"))%(continue())%(end)${value}%(end)', "ac"],
    ['%(repeat(2, outer))%(repeat(3, inner))%(break())%(end)${outer}%(end)', "01"]
  ];
  for (const [source, expected] of templates) {
    assert.equal(evaluateTemplate(source, context).value, expected);
    assert.equal((await evaluateTemplateAsync(source, context)).value, expected);
  }
  for (const source of ["%(break())", "%(continue())", "%(if(true))%(continue())%(end)"]) {
    assert.match(evaluateTemplate(source, context).reasons[0].text, /requires a loop/);
    assert.match((await evaluateTemplateAsync(source, context)).reasons[0].text, /requires a loop/);
  }
  const invalidCollection = '%(foreach (const value of input.values))${value}%(end)';
  assert.match(evaluateTemplate(invalidCollection, { input: { values: "abc" } }).reasons[0].text, /iterable/);
  assert.match((await evaluateTemplateAsync(invalidCollection, { input: { values: "abc" } })).reasons[0].text,
    /iterable/);
});

test("resource effects suspend within expressions and resume without repeating earlier effects", async () => {
  const resource = { name: "logo.svg" };
  let reads = 0, previousCalls = 0;
  const context = { input: { logo: resource }, functions: [{ name: "count", parameters: [], native() { previousCalls++; return "prefix-"; } }],
    resourceDataUrl: async received => { assert.equal(received, resource); reads++; await Promise.resolve(); return "data:image/svg+xml;base64,QQ=="; } };
  const result = await evaluateTemplateAsync('${count() + input.logo.dataUrl()}', context);
  assert.equal(result.value, "prefix-data:image/svg+xml;base64,QQ==");
  assert.equal(reads, 1);
  assert.equal(previousCalls, 1);
});

test("resource effects work in nested expressions, conditions, and template loops", async () => {
  const input = { logos: [{ name: "a" }, { name: "b" }] };
  const context = { input, resourceDataUrl: async resource => `data:${resource.name}` };
  assert.equal((await evaluateTemplateAsync('%(foreach (const logo of input.logos))${logo.dataUrl()}%(end)', context)).value,
    "data:adata:b");
  assert.equal((await evaluateTemplateAsync('${input.logos[0].dataUrl() ? "yes" : "no"}', context)).value, "yes");
  assert.equal((await evaluateTemplateAsync('${false && input.logos[0].dataUrl()}', context)).value, "false");
  assert.equal((await evaluateTemplateAsync('${map(input.logos, logo, logo.dataUrl()).size()}', context)).value, "2");
});

test("a PlateScript function can wait for a resource without exposing async syntax", async () => {
  const resource = { name: "badge" };
  const context = { input: { logo: resource }, functions: [{ name: "badgeUrl", parameters: ["resource"],
    source: '"prefix:" + input.resource.dataUrl()' }],
    resourceDataUrl: async received => { assert.equal(received, resource); return "data:badge"; } };
  assert.equal((await evaluateTemplateAsync('${badgeUrl(input.logo)}', context)).value, "prefix:data:badge");
});

test("the asynchronous template path preserves repeat and while instructions", async () => {
  assert.equal((await evaluateTemplateAsync('%(repeat(3, index))${index}%(end)', { input: null })).value, "012");
  assert.equal((await evaluateTemplateAsync('%(let i = 0)%(while(i < 3))${i}%{ i = i + 1; }%(end)',
    { input: null })).value, "012");
});

test("resource waits preserve nearest-loop break and continue", async () => {
  const context = { input: { logos: [{ name: "a" }, { name: "skip" }, { name: "b" }, { name: "stop" }] },
    resourceDataUrl: async resource => `data:${resource.name}` };
  const template = '%{ foreach (const logo of input.logos) { if (logo.name == "skip") { continue(); }; if (logo.name == "stop") { break(); }; emit(logo.dataUrl()); } }';
  assert.equal((await evaluateTemplateAsync(template, context)).value, "data:adata:b");
});


test("template foreach header uses of and handles long whitespace without backtracking", () => {
  assert.deepEqual(parseForeachInstruction("foreach (const item of input.items)"),
    { name: "item", collection: "input.items" });
  assert.equal(parseForeachInstruction("foreach (const item in input.items)"), undefined);
  assert.equal(parseForeachInstruction("foreach(let A of " + " ".repeat(100_000)), undefined);
});
