# PlateScript for TypeScript

`@dev.hiconic/platescript` is a local parser and evaluator for modeled template expressions. It runs in a browser or Node without a service call. Values may be ordinary JavaScript objects or hiconic.js model instances. `HiconicTypeCatalog` resolves property and enum information from live hiconic.js reflections, so there is no second schema to maintain.

```ts
import { evaluateTemplate } from "@dev.hiconic/platescript";

const result = evaluateTemplate("Hello ${input.name}", { input: { name: "Ada" } });
if (result.reasons.length) console.error(result.reasons);
else console.log(result.value);
```

The parser and evaluator expose `PlateParseTask` and `PlateEvaluationTask`. Call `step(budget)` repeatedly to process large templates in browser computation slices. Source ranges use UTF-16 offsets, matching browser editors. The parser accepts property paths, calls, typed literals, operators, and conditionals. It reports unsupported structural instructions as parse reasons.

`evaluateTemplate(..., "html")` escapes expression output. `evaluateHtmlDom` instead evaluates text nodes and attributes on a cloned DOM tree. The included demo evaluates an actual hiconic.js `Resource` model instance and builds to static files with `npm run demo:build`.

Current scope is an expression and interpolation core. PlateScript declarations, template instructions, and structural HTML/WYSIWYG loops are still to be ported before it can replace the Java evaluator. The demo intentionally exposes only the supported subset.
