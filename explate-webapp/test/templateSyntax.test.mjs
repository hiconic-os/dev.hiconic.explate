import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { functionReferences, templateRanges } from "../src/templateSyntax.ts";
import { parseEditorExpression, parseEditorInstruction } from "../../platescript-js/build/index.js";

const navigationBundle = await build({ entryPoints: [new URL("../src/templateNavigation.ts", import.meta.url).pathname],
  bundle: true, format: "esm", platform: "node", write: false });
const navigation = await import(`data:text/javascript;base64,${Buffer.from(navigationBundle.outputFiles[0].text).toString("base64")}`);
const graphBundle = await build({ entryPoints: [new URL("../src/syntaxGraph.ts", import.meta.url).pathname],
  bundle: true, format: "esm", platform: "node", write: false });
const graph = await import(`data:text/javascript;base64,${Buffer.from(graphBundle.outputFiles[0].text).toString("base64")}`);
const highlightBundle = await build({ entryPoints: [new URL("../src/highlightCode.ts", import.meta.url).pathname],
  bundle: true, format: "esm", platform: "node", write: false });
const code = await import(`data:text/javascript;base64,${Buffer.from(highlightBundle.outputFiles[0].text).toString("base64")}`);

test("modeled graph topology renders without knowing a form name", () => {
  const definition = { kind: "sequence", children: [
    { kind: "terminal", label: "customForm" },
    { kind: "optional", children: [{ kind: "slot", label: "value", target: "arguments" }] },
    { kind: "repeat", children: [{ kind: "terminal", label: ";" }] }
  ] };
  const layout = graph.layoutSyntax(graph.modelSyntax(definition));
  assert.deepEqual(layout.shapes.map(shape => shape.label), ["customForm", "value", ";"]);
  assert.equal(layout.shapes.find(shape => shape.label === "value")?.target, "arguments");
  assert.equal(layout.paths.some(path => path.includes("NaN")), false);
  assert.deepEqual(graph.layoutSyntax(graph.templateFormGraph("output")).shapes.map(shape => shape.label),
    ["${", "expression", "}"]);
});

test("highlighted examples retain copyable source text", () => {
  const source = '<li>${formatNumber(input.total, "#,##0.00")}</li>\n#{comment}';
  const tokens = code.highlightCode(source);
  assert.equal(tokens.map(token => token.text).join(""), source);
  for (const kind of ["tag", "marker", "call", "path", "string", "comment"])
    assert.equal(tokens.some(token => token.kind === kind), true, kind);
});

test("highlighted PlateScript strings do not acquire keyword or operator colors", () => {
  const source = '<p>${"if + input.name" + input.name}</p>';
  const tokens = code.highlightCode(source);
  assert.equal(tokens.map(token => token.text).join(""), source);
  assert.ok(tokens.some(token => token.text === '"if + input.name"' && token.kind === "string"));
  assert.ok(tokens.some(token => token.text === "+" && token.kind === "operator"));
});

const functions = [
  { name: "foreach", kind: "instruction", typeSignature: "instruction.ForEach", blockStart: true,
    bindingNameArgument: 1, bindingSourceArgument: 0, bindingLifetime: "block" },
  { name: "if", kind: "instruction", typeSignature: "instruction.If", blockStart: true },
  { name: "let", kind: "instruction", typeSignature: "instruction.Var", blockStart: false },
  { name: "const", kind: "instruction", typeSignature: "instruction.Var", blockStart: false },
  { name: "foreach", kind: "function", typeSignature: "function.Each", opensScope: true,
    bindingNameArgument: 1, bindingSourceArgument: 0, bindingBodyArgument: 2, bindingLifetime: "body" },
  { name: "map", kind: "function", typeSignature: "function.Map", opensScope: true,
    bindingNameArgument: 1, bindingSourceArgument: 0, bindingBodyArgument: 2, bindingLifetime: "body" },
  { name: "let", kind: "function", typeSignature: "function.Bind",
    bindingNameArgument: 0, bindingSourceArgument: 1, bindingLifetime: "remainder" },
  { name: "block", kind: "function", typeSignature: "function.Block", allowsDeclarations: true },
  { name: "format-number", kind: "function", typeSignature: "function.FormatNumber" },
  { name: "add", kind: "function", typeSignature: "function.Add", aliases: ["+"] },
  { name: "le", kind: "function", typeSignature: "function.Le", aliases: ["<="] },
  { name: "ne", kind: "function", typeSignature: "function.Ne", aliases: ["!="] }
];

function links(source) {
  return functionReferences(source, functions).map(({ from, to, signature }) =>
    [source.slice(from, to), signature]);
}

test("references distinguish two forms backed by one model type", () => {
  const source = '%(let x = "a") %(const y = "b")';
  assert.deepEqual(functionReferences(source, functions, "modern").map(item => item.functionName), ["let", "const"]);
});

test("PlateScript links nested function calls and pipeline stages", () => {
  const source = '${add(2, add(input.quantity, 3)) | formatNumber(pattern: "#,##0")}';
  assert.deepEqual(functionReferences(source, functions, "modern").map(item => source.slice(item.from, item.to)),
    ["add", "add", "formatNumber"]);
  assert.deepEqual(functionReferences(source, functions).map(item => source.slice(item.from, item.to)),
    ["add", "add", "formatNumber"]);
});

test("modern silent blocks remain one editor range with nested braces", () => {
  const source = '%{ foreach (line of input.lines) { emit(line.product); } }';
  const ranges = templateRanges(source);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].opening, "%{");
  assert.equal(ranges[0].to, source.length - 1);
  assert.deepEqual(functionReferences(source, [{ name: "emit", kind: "function", typeSignature: "function.Emit" }], "modern")
    .map(item => source.slice(item.from, item.to)), ["emit"]);
  assert.deepEqual(functionReferences(source, functions, "modern").filter(item => item.signature === "function.Each")
    .map(item => source.slice(item.from, item.to)), ["foreach"]);
});

test("modern template declarations keep navigable aliases across template sections", () => {
  const source = '%(const customer = input.customer) ${customer.address.street}';
  const street = source.indexOf("customer.address.street");
  assert.equal(navigation.bindingsAt(source, street, functions, {}, "modern").get("customer"), "input.customer");
  assert.equal(navigation.linksIn(source, functions, {}, "modern")
    .find(item => item.from === street)?.path, "input.customer");
});

test("modern for links its form, declaration and body path without leaking the binding", async () => {
  const source = '%{ foreach (line of input.lines) { emit(line.product); } } ${line.product}';
  const links = navigation.linksIn(source, functions, {}, "modern");
  const declaration = source.indexOf("line of");
  const product = source.indexOf("line.product") + "line.".length;
  assert.equal(links.find(item => item.from === source.indexOf("for"))?.signature, "function.Each");
  assert.equal(links.find(item => item.from === declaration)?.path, "input.lines");
  assert.equal(links.find(item => item.from === product)?.path, "input.lines.product");
  assert.equal(links.find(item => item.from === source.lastIndexOf("line.product")), undefined);
  const completion = await navigation.completionAt(source, product, "Order", [
    { signature: "Order", properties: [{ name: "lines", typeSignature: "List<OrderLine>" }] },
    { signature: "OrderLine", properties: [{ name: "product", typeSignature: "string" }] }
  ], functions, undefined, {}, "modern");
  assert.equal(completion?.options.find(item => item.label === "product")?.type, "property");
});

test("modern AST navigation follows computed receivers and scoped foreach variables", async () => {
  const date = { signature: "LocalDate", memberFunctions: [
    { name: "plus", typeSignature: "function.DatePlus", resultType: "LocalDate", operatorSymbol: "+" },
    { name: "format", typeSignature: "function.DateFormat", resultType: "string" }
  ] };
  const types = [
    { signature: "Order", properties: [
      { name: "date", typeSignature: "LocalDate" },
      { name: "lines", typeSignature: "list<OrderLine>" }
    ] },
    { signature: "OrderLine", properties: [{ name: "product", typeSignature: "string" }] },
    date, { signature: "TimeSpan", properties: [] }
  ];
  const source = '${(input.date + TimeSpan{5}).format("yyyy")} %{ foreach (const line of input.lines) { emit(line.product); } }';
  const links = navigation.linksIn(source, functions, {}, "modern", types, "Order");
  assert.equal(links.find(item => item.from === source.indexOf("format"))?.signature, "function.DateFormat");
  assert.equal(links.find(item => item.from === source.indexOf("TimeSpan"))?.typeSignature, "TimeSpan");
  assert.equal(links.find(item => item.from === source.indexOf("line.product") + 5)?.path, "input.lines.product");
  const prefix = '${(input.date + TimeSpan{5}).for';
  const completion = await navigation.completionAt(prefix, prefix.length, "Order", types, functions, undefined, {}, "modern");
  assert.equal(completion?.options.find(item => item.label === "format()")?.type, "member");
  const loopPrefix = '%{ foreach (const line of input.lines) { emit(line.';
  const loopCompletion = await navigation.completionAt(loopPrefix, loopPrefix.length, "Order", types, functions, undefined, {}, "modern");
  assert.equal(loopCompletion?.options.find(item => item.label === "product")?.type, "property");
});

test("parsed template instruction links its own model and nested input path", () => {
  const source = '%(foreach (const line of input.lines))';
  const range = templateRanges(source)[0];
  const parsed = parseEditorInstruction(source.slice(range.from, range.to), range.from);
  const links = navigation.linksIn(source, functions, {}, "modern", [
    { signature: "Order", properties: [{ name: "lines", typeSignature: "list<OrderLine>" }] }
  ], "Order", [{ from: range.from, to: range.to, expression: parsed.expression,
    instructionName: parsed.nameRange }]);
  assert.equal(links.find(item => item.from === source.indexOf("foreach"))?.signature, "instruction.ForEach");
  assert.equal(links.find(item => item.from === source.indexOf("lines"))?.path, "input.lines");
});

test("map instruction retains both typed bindings in following template segments", async () => {
  const source = '%(foreach (const key, const value of input.prices))${value.for';
  const types = [
    { signature: "Order", properties: [{ name: "prices", typeSignature: "map<string,Money>" }] },
    { signature: "Money", memberFunctions: [{ name: "format", typeSignature: "member.MoneyFormat", resultType: "string" }] }
  ];
  const bindings = navigation.bindingsAt(source, source.indexOf('${value'), functions, {}, "modern");
  assert.equal(bindings.get("key"), "@map-key:input.prices");
  assert.equal(bindings.get("value"), "@map-value:input.prices");
  const completion = await navigation.completionAt(source, source.length, "Order", types, functions, undefined, {}, "modern");
  assert.equal(completion?.options.find(item => item.label === "format()")?.type, "member");
});

test("language map loop completes members on its value binding", async () => {
  const source = '%{ foreach (const key, const value of input.prices) { emit(value.for';
  const types = [
    { signature: "Order", properties: [{ name: "prices", typeSignature: "map<string,Money>" }] },
    { signature: "Money", memberFunctions: [{ name: "format", typeSignature: "member.MoneyFormat", resultType: "string" }] }
  ];
  const completion = await navigation.completionAt(source, source.length, "Order", types, functions, undefined, {}, "modern");
  assert.equal(completion?.options.find(item => item.label === "format()")?.type, "member");
});

test("member functions stay out of global completion", async () => {
  const source = '${fo';
  const completion = await navigation.completionAt(source, source.length, "Order", [], [
    { name: "format", kind: "member", typeSignature: "member.Format" },
    { name: "foreach", kind: "function", typeSignature: "function.Foreach" }
  ], undefined, {}, "modern");
  assert.ok(completion?.options.some(item => item.label === "foreach"));
  assert.equal(completion?.options.some(item => item.label === "format"), false);
});

test("links nested functions and block instructions at their exact source positions", () => {
  const source = '%(foreach (const line of input.lines))\n${formatNumber(add(line.quantity, 1), "#,##0.00")}\n%(if(line.active))';
  assert.deepEqual(links(source), [
    ["foreach", "instruction.ForEach"],
    ["formatNumber", "function.FormatNumber"],
    ["add", "function.Add"],
    ["if", "instruction.If"]
  ]);
});

test("ignores quoted text, comments, escaped markers and ordinary HTML", () => {
  const source = '\\%(if (input.active)) #{%(foreach (const line of input.lines))} <p>add(1, 2)</p> ${"add(1, 2)"} ${add(1, 2)}';
  assert.deepEqual(links(source), [["add", "function.Add"]]);
});

test("keeps nested braces and parentheses inside their enclosing markers", () => {
  const source = '${add(Value{value: add(1, 2)}, 3)} %(if (add(4, 5)))';
  assert.deepEqual(links(source), [
    ["add", "function.Add"], ["add", "function.Add"],
    ["if", "instruction.If"], ["add", "function.Add"]
  ]);
  assert.equal(templateRanges(source).length, 2);
});

test("unfinished editor input stays scannable", () => {
  const source = "${add(input.quantity";
  assert.deepEqual(links(source), [["add", "function.Add"]]);
});

test("positions remain correct after supplementary Unicode characters", () => {
  const source = '${add("✨😀", add(1, 2))}';
  const references = functionReferences(source, functions);
  assert.equal(references.length, 2);
  assert.equal(references[1].from, source.lastIndexOf("add"));
});

test("recognizes symbolic function aliases inside expression blocks", () => {
  const source = "${{ let n = 2; n + 3; 2 <= 3; 2 != 3; }}";
  const found = navigation.linksIn(source, functions);
  assert.deepEqual(found.filter(item => item.signature).map(item => [source.slice(item.from, item.to), item.signature]),
    [["let", "function.Bind"], ["+", "function.Add"], ["<=", "function.Le"], ["!=", "function.Ne"]]);
});

test("offers function completion inside nested expressions", async () => {
  const source = "${add(1, ad";
  const result = await navigation.completionAt(source, source.length, undefined, [], functions);
  assert.equal(result?.options.find(item => item.label === "add")?.type, "function");
  const symbolic = "${1 + ad";
  const symbolicResult = await navigation.completionAt(symbolic, symbolic.length, undefined, [], functions);
  assert.equal(symbolicResult?.options.find(item => item.label === "add")?.type, "function");
});

test("expression loop variables keep their model path for links and completion", async () => {
  const source = "${foreach (const line of input.lines) { emit(line.product); }}";
  const link = navigation.linksIn(source, functions).find(item => source.slice(item.from, item.to) === "product");
  assert.equal(link?.path, "input.lines.product");
  const position = source.indexOf("line.product") + "line.".length;
  const result = await navigation.completionAt(source, position, "Order", [
    { signature: "Order", properties: [{ name: "lines", typeSignature: "List<OrderLine>" }] },
    { signature: "OrderLine", properties: [{ name: "product", typeSignature: "string" }] }
  ], functions);
  assert.equal(result?.options.find(item => item.label === "product")?.type, "property");
});

test("member completion preserves collection receivers and resolves loop elements", async () => {
  const types = [
    { signature: "Order", properties: [{ name: "lines", typeSignature: "list<OrderLine>" }] },
    { signature: "OrderLine", properties: [{ name: "product", typeSignature: "string" }] }
  ];
  const resolveType = async signature => {
    if (signature === "list<OrderLine>") return { signature, memberFunctions: [
      { name: "get", resultType: "OrderLine" }, { name: "size", resultType: "integer" }
    ] };
    throw new Error(`Unknown type ${signature}`);
  };
  const collection = "${input.lines.";
  const listCompletion = await navigation.completionAt(collection, collection.length, "Order", types, functions, resolveType, {}, "modern");
  assert.equal(listCompletion?.options.find(item => item.label === "get()")?.type, "member");
  assert.equal(listCompletion?.options.find(item => item.label === "size()")?.detail, "integer");
  assert.equal(listCompletion?.options.some(item => item.label === "product"), false);

  const loop = "%{ foreach (line of input.lines) { emit(line.";
  const elementCompletion = await navigation.completionAt(loop, loop.length, "Order", types, functions, resolveType, {}, "modern");
  assert.equal(elementCompletion?.options.find(item => item.label === "product")?.type, "property");
});

test("modern template foreach declaration exposes its item and its member functions", async () => {
  const source = "%(foreach(const document of input.attachments))<p>${document.</p>%(end)";
  const position = source.indexOf("document.") + "document.".length;
  const types = [{ signature: "Order", properties: [{ name: "attachments", typeSignature: "list<Resource>" }] }];
  const resolveType = async signature => {
    if (signature === "Resource") return { signature, memberFunctions: [{ name: "dataUrl", resultType: "string" }] };
    throw new Error(`Unknown type ${signature}`);
  };
  const completed = await navigation.completionAt(source, position, "Order", types, functions, resolveType, {}, "modern");
  assert.equal(completed?.options.find(item => item.label === "dataUrl()")?.type, "member");
  assert.equal(navigation.linksIn(source, functions, {}, "modern")
    .find(item => source.slice(item.from, item.to) === "document")?.path, "input.attachments");
});

test("modern foreach variables appear in root completion", async () => {
  const source = "%(foreach (const line of input.lines))${li";
  const completed = await navigation.completionAt(source, source.length, "Order", [], functions,
    undefined, {}, "modern");
  assert.equal(completed?.options.find(item => item.label === "line")?.detail, "input.lines");
});

test("modern loop declarations retain the collection path", () => {
  for (const qualifier of ["let", "const"]) {
    const source = `%{ foreach (${qualifier} line of input.lines) { emit(line.product); } }`;
    const link = navigation.linksIn(source, functions, {}, "modern").find(item => source.slice(item.from, item.to) === "product");
    assert.equal(link?.path, "input.lines.product");
  }
});

test("let paths are navigable only while their lexical block is open", async () => {
  const source = "${let customer = input.customer; customer.address.street}";
  const street = source.indexOf("customer.address.street") + "customer.address.".length;
  const link = navigation.linksIn(source, functions).find(item => item.from === street);
  assert.equal(link?.path, "input.customer.address.street");
  const completion = await navigation.completionAt(source, street, "Order", [
    { signature: "Order", properties: [{ name: "customer", typeSignature: "Customer" }] },
    { signature: "Customer", properties: [{ name: "address", typeSignature: "Address" }] },
    { signature: "Address", properties: [{ name: "street", typeSignature: "string" }] }
  ], functions);
  assert.equal(completion?.options.find(item => item.label === "street")?.type, "property");
  const outside = "${let customer = input.customer; customer.address} ${customer.address}";
  const last = outside.lastIndexOf("customer.address");
  assert.equal(navigation.linksIn(outside, functions).find(item => item.from === last), undefined);
});

test("nested expression loop bindings do not leak beyond the loop", () => {
  const source = "%{ foreach (const line of input.lines) { emit(line.product); } } ${line.product}";
  const first = source.indexOf("line.product");
  const second = source.lastIndexOf("line.product");
  const links = navigation.linksIn(source, functions);
  assert.equal(links.find(item => item.from === first + "line.".length)?.path, "input.lines.product");
  assert.equal(links.find(item => item.from === second), undefined);
});

test("a differently named form gets its binding behavior from the catalog", () => {
  const custom = [{ name: "iterate", kind: "function", typeSignature: "custom.Iterate", opensScope: true,
    bindingNameArgument: 1, bindingSourceArgument: 0, bindingBodyArgument: 2, bindingLifetime: "body" }];
  const source = "${iterate(input.lines, item, item.product)}";
  const product = source.indexOf("item.product") + "item.".length;
  assert.equal(navigation.linksIn(source, custom).find(item => item.from === product)?.path,
    "input.lines.product");
});

test("repeat index links to its declaration in the language body", () => {
  const source = "%{ repeat ( 3, index) { emit(index); } }";
  const links = navigation.linksIn(source, [...functions,
    { name: "repeat", kind: "function", typeSignature: "function.Repeat" }]);
  const declared = source.indexOf("index");
  const used = source.lastIndexOf("index");
  assert.equal(links.find(item => item.from === declared)?.declarationFrom, declared);
  assert.equal(links.find(item => item.from === used)?.declarationFrom, declared);
  assert.equal(links.find(item => source.slice(item.from, item.to) === "repeat")?.signature, "function.Repeat");
});

test("let bindings inside an expression loop resolve through the loop variable", () => {
  const source = "%{ foreach (const line of input.lines) { let product = line.product; emit(product.name); } }";
  const name = source.indexOf("product.name") + "product.".length;
  assert.equal(navigation.linksIn(source, functions).find(item => item.from === name)?.path,
    "input.lines.product.name");
});

test("visible scaffold directives preserve loop bindings for links and completion", async () => {
  const source = '<ul><li>%(foreach (const line of input.lines, promote: ListItem{scaffold: true}))</li>'
    + '<li>${line.product}</li><li>${line.}</li><li>%(end)</li></ul>';
  const link = navigation.linksIn(source, functions).find(item => source.slice(item.from, item.to) === "product");
  assert.equal(link?.path, "input.lines.product");
  const position = source.indexOf("line.}") + "line.".length;
  const result = await navigation.completionAt(source, position, "Order", [
    { signature: "Order", properties: [{ name: "lines", typeSignature: "List<OrderLine>" }] },
    { signature: "OrderLine", properties: [{ name: "product", typeSignature: "string" }] }
  ], functions);
  assert.equal(result?.options.find(item => item.label === "product")?.type, "property");
});

test("directive bindings follow catalog metadata rather than directive names", () => {
  const custom = [{ name: "iterate", kind: "instruction", typeSignature: "custom.Iterate", blockStart: true,
    bindingNameArgument: 1, bindingSourceArgument: 0, bindingLifetime: "block" }];
  const source = "%(iterate input.lines item)${item.product}%(end)";
  const product = source.indexOf("item.product") + "item.".length;
  assert.equal(navigation.linksIn(source, custom).find(item => item.from === product)?.path,
    "input.lines.product");
});

test("modern instruction names use lower camel case and preserve their binding", () => {
  const source = "%(foreach (const line of input.lines))${line.product}%(end)";
  const links = navigation.linksIn(source, functions, {}, "modern");
  assert.equal(links.find(item => item.from === source.indexOf("foreach"))?.signature, "instruction.ForEach");
  assert.equal(links.find(item => item.from === source.indexOf("line of"))?.path, "input.lines");
  assert.equal(links.find(item => item.from === source.indexOf("product"))?.path, "input.lines.product");
});

test("temporal enum literals and grouped member calls offer completion and links", async () => {
  const types = [
    { signature: "Travel", properties: [{ name: "travelDay", typeSignature: "dev.hiconic.temporal.model.LocalDate" }] },
    { signature: "dev.hiconic.temporal.model.LocalDate", properties: [], memberFunctions: [
      { name: "format", typeSignature: "dev.hiconic.template.TemporalFormat", resultType: "string" }] },
    { signature: "com.braintribe.model.time.TimeSpan", kind: "entity", properties: [
      { name: "value", typeSignature: "double" }, { name: "unit", typeSignature: "com.braintribe.model.time.TimeUnit" }] },
    { signature: "com.braintribe.model.time.TimeUnit", kind: "enum", enumConstants: [
      { name: "day" }, { name: "hour" }] }
  ];
  const enumSource = "${input.travelDay + TimeSpan{5, ::d}}";
  const enumPosition = enumSource.indexOf("::d") + 3;
  const enumCompletion = await navigation.completionAt(enumSource, enumPosition, "Travel", types, functions, undefined, {}, "modern");
  assert.equal(enumCompletion?.options.find(item => item.label === "day")?.type, "property");
  const qualified = "${input.travelDay + TimeSpan{5, com.braintribe.model.time.TimeUnit::d}}";
  const qualifiedPosition = qualified.indexOf("::d") + 3;
  assert.equal((await navigation.completionAt(qualified, qualifiedPosition, "Travel", types, functions, undefined, {}, "modern"))
    ?.options.find(item => item.label === "day")?.type, "property");
  const memberSource = "${(input.travelDay + TimeSpan{5, ::day}).f}";
  const memberPosition = memberSource.indexOf(".f}") + 2;
  assert.equal((await navigation.completionAt(memberSource, memberPosition, "Travel", types, functions, undefined, {}, "modern"))
    ?.options.find(item => item.label === "format()")?.type, "member");
  const linkSource = memberSource.replace(".f}", ".format(\"dd.MM.yyyy\")}");
  assert.equal(navigation.linksIn(linkSource, functions, {}, "modern").find(item =>
    linkSource.slice(item.from, item.to) === "format")?.memberReceiverPath, "input.travelDay");
  const literal = "${input.travelDay + TimeSpan{5, ::day}}";
  const literalLinks = navigation.linksIn(literal, functions, {}, "modern", types);
  assert.equal(literalLinks.find(item => literal.slice(item.from, item.to) === "TimeSpan")?.typeSignature,
    "com.braintribe.model.time.TimeSpan");
  assert.equal(literalLinks.find(item => literal.slice(item.from, item.to) === "day")?.typeSignature,
    "com.braintribe.model.time.TimeUnit");
  const qualifiedLinks = navigation.linksIn(qualified.replace("::d", "::day"), functions, {}, "modern", types);
  assert.equal(qualifiedLinks.find(item => qualified.slice(item.from, item.to) === "com.braintribe.model.time.TimeUnit")?.typeSignature,
    "com.braintribe.model.time.TimeUnit");
  assert.equal(navigation.linksIn("${TimeSpan{5, ::days}}", functions, {}, "modern", types)
    .some(item => item.typeSignature === "com.braintribe.model.time.TimeUnit"), false);
});

test("typed literals derive enum navigation from their model rather than a built-in type name", async () => {
  const types = [
    { signature: "demo.Schedule", kind: "entity", properties: [{ name: "phase", typeSignature: "demo.Phase" }] },
    { signature: "demo.Phase", kind: "enum", enumConstants: [{ name: "open" }, { name: "closed" }] }
  ];
  const partial = "${Schedule{::o}}";
  const position = partial.indexOf("::o") + 3;
  assert.equal((await navigation.completionAt(partial, position, undefined, types, [], undefined, {}, "modern"))
    ?.options.find(item => item.label === "open")?.detail, "demo.Phase");
  const source = "${Schedule{::open}}";
  const links = navigation.linksIn(source, [], {}, "modern", types);
  assert.equal(links.find(item => source.slice(item.from, item.to) === "Schedule")?.typeSignature, "demo.Schedule");
  assert.equal(links.find(item => source.slice(item.from, item.to) === "open")?.typeSignature, "demo.Phase");
  assert.equal(navigation.linksIn(source, [], {}, "modern", [...types, ...types]).find(item =>
    source.slice(item.from, item.to) === "Schedule")?.typeSignature, "demo.Schedule");
  assert.equal(navigation.linksIn(source, [], {}, "modern", [...types, { ...types[0], signature: "other.Schedule" }])
    .some(item => source.slice(item.from, item.to) === "Schedule"), false);
});

test("worker-parsed enum completion follows the typed literal model", async () => {
  const types = [
    { signature: "demo.Schedule", kind: "entity", properties: [{ name: "phase", typeSignature: "demo.Phase" }] },
    { signature: "demo.Phase", kind: "enum", enumConstants: [{ name: "open" }, { name: "closed" }] }
  ];
  const source = "${Schedule{::o";
  const parsed = parseEditorExpression(source.slice(2), 2).expression;
  const completion = await navigation.completionAt(source, source.length, undefined, types, [], undefined, {}, "modern", parsed);
  assert.equal(completion?.from, source.length - 1);
  assert.equal(completion?.options.find(item => item.label === "open")?.detail, "demo.Phase");
});

test("worker-parsed strings cannot trigger path completion or links", async () => {
  const source = '${"input.name"}';
  const types = [{ signature: "demo.Input", properties: [{ name: "name", typeSignature: "string" }] }];
  const parsed = parseEditorExpression(source.slice(2, -1), 2).expression;
  assert.equal((await navigation.completionAt(source, source.length - 1, "demo.Input", types, [],
    undefined, {}, "modern", parsed))?.options.length ?? 0, 0);
  assert.deepEqual(navigation.linksIn(source, [], {}, "modern", types, "demo.Input"), []);
});

test("typed collection names link to the collection and element types", () => {
  const source = "${foreach (const x of list<integer>[1,2,3]) { emit(x); }}";
  const types = [{ signature: "list<object>", kind: "collection" }, { signature: "integer", kind: "scalar" }];
  const links = navigation.linksIn(source, [], {}, "modern", types);
  assert.equal(links.find(item => source.slice(item.from, item.to) === "list")?.typeSignature, "list<object>");
  assert.equal(links.find(item => source.slice(item.from, item.to) === "integer")?.typeSignature, "integer");
});
