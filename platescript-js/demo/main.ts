import { Resource } from "@dev.hiconic/gm_gm-core-api";
import { HiconicTypeCatalog, evaluateTemplate, parseTemplate, validateExpression } from "../build/index.js";
import "./style.css";

const source = document.querySelector<HTMLTextAreaElement>("#source")!;
const preview = document.querySelector<HTMLIFrameElement>("#preview")!;
const resultSource = document.querySelector<HTMLElement>("#source-result")!;
const status = document.querySelector<HTMLElement>("#status")!;
const modelView = document.querySelector<HTMLElement>("#model")!;
const inputView = document.querySelector<HTMLElement>("#input")!;

const input = Resource.create();
input.name = "journey-plan.pdf";
input.mimeType = "application/pdf";
input.creator = "Ada";
input.fileSize = 125000n;
input.created = new Date("2026-12-19T10:30:00Z");
const typeSignature = Resource.getTypeSignature();
const catalog = new HiconicTypeCatalog({ findType: signature => signature === typeSignature ? Resource : undefined });
const reflected = catalog.resolve(typeSignature);
modelView.textContent = `${typeSignature}\n${Object.entries(reflected?.properties ?? {}).map(([name, type]) => `${name}: ${type}`).join("\n")}`;
inputView.textContent = `name: ${input.name}\nmimeType: ${input.mimeType}\ncreator: ${input.creator}\nfileSize: ${input.fileSize}\ncreated: ${input.created.toISOString()}`;
source.value = `<article>\n  <h2>Resource: \${input.name}</h2>\n  <p>Created: \${input.created.format("dd.MM.yyyy")}</p>\n  <p>Type: \${input.mimeType}</p>\n  <p>Message: \${"Prepared by " + input.creator}</p>\n</article>`;

function render() {
  const parsed = parseTemplate(source.value);
  const reasons = [...parsed.reasons];
  if (parsed.value) for (const segment of parsed.value.segments) if (segment.kind !== "text")
    reasons.push(...validateExpression(segment.expression, typeSignature, catalog));
  if (reasons.length) {
    status.textContent = `${reasons.length} issue(s)`;
    resultSource.textContent = reasons.map(reason => `${reason.type} at ${reason.range.from}: ${reason.text}`).join("\n");
    preview.srcdoc = ""; return;
  }
  const evaluated = evaluateTemplate(parsed.value!, { input, inputType: typeSignature, types: catalog, zone: "UTC" }, "html");
  if (evaluated.reasons.length) {
    status.textContent = `${evaluated.reasons.length} issue(s)`;
    resultSource.textContent = evaluated.reasons.map(reason => `${reason.type} at ${reason.range.from}: ${reason.text}`).join("\n");
    preview.srcdoc = ""; return;
  }
  status.textContent = "Evaluated in this browser";
  resultSource.textContent = evaluated.value!;
  preview.srcdoc = `<style>body{font:15px/1.5 system-ui,sans-serif;color:#243037;padding:16px}</style>${evaluated.value!}`;
}
document.querySelector<HTMLButtonElement>("#evaluate")!.addEventListener("click", render);
render();
