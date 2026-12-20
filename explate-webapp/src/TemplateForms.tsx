import { For, Show } from "solid-js";
import { ArrowLeft, Braces, Code2, ListTree } from "lucide-solid";
import { SyntaxRailroad } from "./SyntaxDiagram";
import { HighlightedCode } from "./HighlightedCode";
import { templateFormGraph, type TemplateForm } from "./syntaxGraph";

const forms: TemplateForm[] = ["output", "silent", "instruction", "comment"];
const marker: Record<TemplateForm, string> = {
  output: "${…}", silent: "%{…}", instruction: "%(…)", comment: "#{…}",
};

export function TemplateForms(props: {
  dialect: "modern" | "classic";
  translate: (key: string) => string;
  selected?: TemplateForm;
  select: (form: TemplateForm) => void;
  overview: () => void;
  openFunctions: () => void;
  openInstructions: () => void;
}) {
  const t = props.translate;
  const visible = () => forms.filter(form => form !== "silent" || props.dialect === "modern");
  const follow = (target: string) => {
    if (target === "functions") props.openFunctions();
    if (target === "instructions") props.openInstructions();
  };
  return <div class="detail guide template-forms">
    <Show when={props.selected} fallback={<>
      <h2>{t("templateForms")}</h2>
      <p>{t("templateFormsIntro")}</p>
      <p>{t("templateFormsBoundary")}</p>
      <div class="template-form-grid"><For each={visible()}>{form =>
        <button class="function-card template-form-card" onClick={() => props.select(form)}>
          <div class="function-card-head"><strong>{t(`templateForm_${form}`)}</strong><code>{marker[form]}</code></div>
          <p class="function-card-preview">{t(`templateForm_${form}_description`)}</p>
        </button>
      }</For></div>
    </>}>
      {form => <>
        <button class="subtle icon-button template-form-back" onClick={props.overview}><ArrowLeft size={15}/>{t("templateForms")}</button>
        <h2>{t(`templateForm_${form()}`)}</h2>
        <p>{t(`templateForm_${form()}_description`)}</p>
        <SyntaxRailroad node={templateFormGraph(form())} label={t("syntax")}
          legend={t("syntaxGraphLegend")} onTarget={follow}/>
        <h3>{t("example")}</h3>
        <Show when={form() === "output"}><HighlightedCode source={props.dialect === "modern"
          ? '${input.customer.firstName}\n${input.total | formatNumber("#,##0.00")}'
          : '${input.customer.firstName}\n${input.total | (format-number "#,##0.00")}'}/>
          <p>{t("templateForm_output_pipe")}</p>
          <button class="subtle icon-button" onClick={props.openFunctions}><Braces size={15}/>{t("functions")}</button></Show>
        <Show when={form() === "silent"}><HighlightedCode source={'%{ const subtotal = input.total; emit(subtotal); }'}/>
          <button class="subtle icon-button" onClick={props.openFunctions}><Code2 size={15}/>{t("functions")}</button></Show>
        <Show when={form() === "instruction"}><HighlightedCode source={props.dialect === "modern"
          ? '%(foreach (const line of input.lines))\n  <li>${line.product}</li>\n%(end)'
          : '%(for-each input.lines line)\n  <li>${line.product}</li>\n%(end)'}/>
          <p>{t("templateForm_instruction_block")}</p>
          <button class="subtle icon-button" onClick={props.openInstructions}><ListTree size={15}/>{t("instructions")}</button>
        </Show>
        <Show when={form() === "comment"}><HighlightedCode source={'#{Explain the template here}'}/></Show>
      </>}
    </Show>
  </div>;
}
