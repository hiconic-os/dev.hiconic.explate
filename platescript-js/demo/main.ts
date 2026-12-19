import "@dev.hiconic/gm_gm-core-api";
import { Resource } from "@dev.hiconic/gm_gm-core-api";
import { HiconicTypeCatalog, evaluateTemplate, parseTemplate, validateExpression, type PlateReason } from "../build/index.js";
import "./style.css";

const source = document.querySelector<HTMLTextAreaElement>("#source")!;
const exampleSelect = document.querySelector<HTMLSelectElement>("#example")!;
const preview = document.querySelector<HTMLIFrameElement>("#preview")!;
const resultSource = document.querySelector<HTMLElement>("#source-result")!;
const status = document.querySelector<HTMLElement>("#status")!;
const issues = document.querySelector<HTMLElement>("#issues")!;
const modelView = document.querySelector<HTMLElement>("#model-list")!;
const modelName = document.querySelector<HTMLElement>("#model-name")!;
const inputView = document.querySelector<HTMLElement>("#input")!;

const input = Resource.create();
input.name = "journey-plan.pdf";
input.mimeType = "application/pdf";
input.creator = "Ada";
input.fileSize = 125000n;
input.created = new Date("2026-12-19T10:30:00Z");
const typeSignature = Resource.getTypeSignature();
const catalog = new HiconicTypeCatalog({ findType: signature => signature === typeSignature ? Resource : undefined });
const functions = [
  { name: "label", parameters: ["value", "suffix"], source: 'input.value + " [" + input.suffix + "]"' },
  { name: "decorate", receiverType: "string", parameters: ["role"], source: 'input.receiver + " (" + input.role + ")"' },
  { name: "announce", parameters: ["text"], source: "emit(input.text)" }
];
const reflected = catalog.resolve(typeSignature);
modelName.textContent = typeSignature;
for (const [name, type] of Object.entries(reflected?.properties ?? {})) {
  const row = document.createElement("div");
  row.className = "model-row";
  const property = document.createElement("code");
  property.textContent = name;
  const value = document.createElement("span");
  value.textContent = type;
  row.append(property, value);
  modelView.append(row);
}
inputView.textContent = `name: ${input.name}\nmimeType: ${input.mimeType}\ncreator: ${input.creator}\nfileSize: ${input.fileSize}\ncreated: ${input.created.toISOString()}`;

const examples = [
  { name: "Resource card", source: `<article>\n  <h2>Resource: \${input.name}</h2>\n  <p>Created: \${input.created.format("dd.MM.yyyy")}</p>\n  <p>Type: \${input.mimeType}</p>\n  <p>Prepared by \${input.creator}</p>\n</article>` },
  { name: "Condition and text", source: `<article>\n  <h2>\${input.name}</h2>\n  <p>\${input.fileSize > 100000 ? "Large resource" : "Small resource"}</p>\n  <p>\${"Prepared by " + input.creator}</p>\n</article>` },
  { name: "Date arithmetic", source: `<article>\n  <h2>Resource schedule</h2>\n  <p>Created: \${input.created.format("dd.MM.yyyy")}</p>\n  <p>Follow-up: \${(input.created + TimeSpan{2, ::day}).format("dd.MM.yyyy")}</p>\n</article>` },
  { name: "PlateScript bodies", source: `<article>\n  <h2>\${label(input.name, "PDF")}</h2>\n  <p>\${input.creator.decorate("reviewer")}</p>\n  <p>%{announce("Generated entirely in this browser")}</p>\n</article>` },
  { name: "Declare functions and members", source: `<article>
  %{ function display(name: string): string { "Prepared by " + name; } }
  %{ function marked(this: string, suffix: string): string { this + suffix; } }
  <h2>\${input.name.marked(" ✓")}</h2>
  <p>\${display(input.creator)}</p>
</article>` },
  { name: "Control flow in a function", source: `<article>
  %{ function summary(name: string): string {
    let result = "";
    repeat (3) { result = result + "•"; };
    if (name == "journey-plan.pdf") { result = result + " ready"; };
    result;
  } }
  <h2>\${input.name}</h2>
  <p>Status: \${summary(input.name)}</p>
</article>` },
  { name: "Try an error", source: `<article>\n  <h2>Find the problem</h2>\n  <p>\${input.unknownProperty}</p>\n</article>` }
];
for (const [index, example] of examples.entries()) {
  const option = document.createElement("option");
  option.value = String(index);
  option.textContent = example.name;
  exampleSelect.append(option);
}
source.value = examples[0].source;

function displayReasons(reasons: PlateReason[]) {
  issues.hidden = false;
  issues.textContent = reasons.map(reason => {
    const line = source.value.slice(0, reason.range.from).split("\n").length;
    const column = reason.range.from - source.value.lastIndexOf("\n", reason.range.from - 1);
    return `${reason.type} · line ${line}, column ${column}: ${reason.text}`;
  }).join("\n");
  status.textContent = `${reasons.length} issue${reasons.length === 1 ? "" : "s"} · see details below`;
  status.dataset.state = "error";
  resultSource.textContent = "";
  preview.srcdoc = "";
}

function render() {
  try {
    const parsed = parseTemplate(source.value);
    const reasons = [...parsed.reasons];
    if (parsed.value) for (const segment of parsed.value.segments) if (segment.kind !== "text")
      reasons.push(...validateExpression(segment.expression, typeSignature, catalog));
    if (reasons.length) { displayReasons(reasons); return; }
    const evaluated = evaluateTemplate(parsed.value!, { input, inputType: typeSignature, types: catalog, functions, zone: "UTC" }, "html");
    if (evaluated.reasons.length) { displayReasons(evaluated.reasons); return; }
    issues.hidden = true;
    issues.textContent = "";
    status.textContent = "Evaluated in this browser";
    status.dataset.state = "success";
    resultSource.textContent = evaluated.value!;
    preview.srcdoc = `<style>body{font:15px/1.5 system-ui,sans-serif;color:#243037;padding:16px;background:#fff}article{max-width:620px;margin:auto}h2{color:#126a78}</style>${evaluated.value!}`;
  } catch (error) {
    displayReasons([{ type: "EvaluationError", text: error instanceof Error ? error.message : String(error), range: { from: 0, to: 0 } }]);
  }
}
exampleSelect.addEventListener("change", () => { source.value = examples[Number(exampleSelect.value)].source; render(); });
source.addEventListener("input", () => { status.textContent = "Changed · press Evaluate"; status.dataset.state = "pending"; });
source.addEventListener("keydown", event => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter") render(); });
document.querySelector<HTMLButtonElement>("#evaluate")!.addEventListener("click", render);
render();
