# PlateScript for TypeScript

`@dev.hiconic/platescript` is a local parser and evaluator for modeled template expressions. It runs in a browser or Node without a service call. Values may be ordinary JavaScript objects or hiconic.js model instances. `HiconicTypeCatalog` resolves property and enum information from live hiconic.js reflections, so there is no second schema to maintain.

```ts
import { evaluateTemplate } from "@dev.hiconic/platescript";

const result = evaluateTemplate("Hello ${input.name}", { input: { name: "Ada" } });
if (result.reasons.length) console.error(result.reasons);
else console.log(result.value);
```

The parser and synchronous evaluator expose `PlateParseTask` and `PlateEvaluationTask`. Call `step(budget)` repeatedly to process ordinary templates in browser computation slices. `evaluateTemplateAsync` evaluates templates whose members wait for resources. `PlateExpressionContinuation` owns explicit expression frames, so a resolved effect resumes its caller without replaying earlier calls. Source ranges use UTF-16 offsets, matching browser editors.

```ts
import { evaluateTemplateAsync } from "@dev.hiconic/platescript";

const result = await evaluateTemplateAsync('<img src="${input.logo.dataUrl()}">', {
  input: { logo },
  resourceDataUrl: async resource => readResourceAsDataUrl(resource)
}, "html");
```

Functions can use PlateScript source instead of a native TypeScript callback. The same body shape is used by Java's `registerPlateScriptFunction`, `registerPlateScriptInstruction`, and source-backed member registrations: `input` is the modeled invocation, including its `receiver` and named arguments. A member may also bind an operator. For example:

```ts
const functions = [{
  name: "decorate", receiverType: "string", parameters: ["suffix"], operator: "+",
  source: 'input.receiver + input.suffix + "!"'
}];
evaluateTemplate('${input.name.decorate("?")}', { input: { name: "Ada" }, functions });
```

Source-defined output actions can call `emit(value)` from a silent `%{...}` expression. Structural `%(...)` instructions can repeat or conditionally render template content; HTML list and table steering elements are promoted from pseudo items and rows before evaluation.

Functions can also be declared in PlateScript itself. `this` makes a function a member; `operator` binds an existing operator spelling to that member. The final expression in the body supplies the result.

```platescript
%{ function greet(name: string): string { "Hello " + name; } }
%{ function decorate(this: string, suffix: string): string { this + suffix; } }
%{ operator +(this: integer, other: integer): integer { this * other; } }
${greet("Ada")}
${"Ada".decorate("!")}
${2 + 3}
```

PlateScript bodies in TypeScript support `let`, `const`, assignment, lexical blocks, `if`, `for`, `while`, `repeat`, `switch`, `break`, and `continue`. Like Java, a block returns its final expression; control statements themselves return no value.

A registry may pass `content: parseExpression(source).value` instead of `source`. The evaluator then uses that expression model directly. For an instruction, `content` may also be a parsed `PlateTemplate`; its text and output expressions are written to the caller's sink. This is the lower-level execution path that source parsing feeds. Value functions and members require expression content.

`evaluateTemplate(..., "html")` escapes expression output. `evaluateHtmlDom` instead evaluates text nodes and attributes on a cloned DOM tree. The included demo evaluates an actual hiconic.js `Resource` model instance and builds to static files with `npm run demo:build`.

The HTML DOM front end supports structural list and table loops. Java remains responsible for Word documents. Explate supplies `resourceDataUrl` from its case resource index, using Web-RPC or ZIP bytes. A future durable process runtime would additionally need modeled, serializable frame values and stable references to the code and data versions.
