import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { BookOpen, Boxes, Braces, CalendarDays, ChevronDown, ChevronRight, CircleDot, Code2, Copy, Download, FileCode2, FileText, Hash, LayoutGrid, ListOrdered, ListTree, Menu, Moon, Play, RotateCcw, Search, Sparkles, Sun, Tags, Type as TypeIcon, Upload, X } from "lucide-solid";
import type { ExplateCaseEnvelope, ExplateEnumConstant, ExplateFunction, ExplateLocalizedText, ExplateProperty, ExplateType, ExplateUseCase } from "@dev.hiconic/explate_explate-api-model";
import { connect, ExplateRequestError, type ExplateApi, type ExplateCaseSource, type ExplateDiagnostic } from "./api";
import { ArchiveCaseSource } from "./archiveSource";
import { StaticCaseSource } from "./staticCaseSource";
import { StyledSelect } from "./StyledSelect";
import { SourceEditor } from "./SourceEditor";
import { WysiwygEditor } from "./WysiwygEditor";
import { SyntaxDiagram } from "./SyntaxDiagram";
import { TemplateForms } from "./TemplateForms";
import type { TemplateForm } from "./syntaxGraph";
import { HighlightedCode } from "./HighlightedCode";
import { detectLanguage, languages, translate, type Language } from "./i18n";
import { localizedFunctionDescription, localizedFunctionGuide } from "./functionLocalization";
import { evaluateInBrowser } from "./browserEvaluation";
import { deployCaseModels } from "./caseModels";

type Crumb = { label: string; signature: string; path?: string; property?: ExplateProperty };
type PlayExample = { id: string; title: string; source: string; dialect: "classic" | "modern" };
type View = { kind: "overview" | "play" | "document" | "type" | "model" | "functions" | "members" | "instructions" | "declarations" | "function" | "guide" | "forms" | "form" | "defaults"; title: string; mode?: "source" | "visual"; signature?: string; path?: string; trail?: Crumb[]; property?: ExplateProperty; example?: PlayExample };
const list = <T,>(value: Iterable<T> | null | undefined): T[] => value ? Array.from(value) : [];
const shortType = (signature: string) => signature.replace(/(?:[\w$]+\.)+([\w$]+)/g, "$1");
const typePackage = (signature: string) => signature.includes(".") ? signature.slice(0, signature.lastIndexOf(".") + 1) : "";
const targetType = (signature: string) => signature.match(/<([^,>]+)/)?.[1] ?? signature;
const builtInLanguageTypes = ["string", "boolean", "integer", "long", "decimal", "date", "list<object>", "set<object>", "map<object,object>"];
const temporalLanguageTypeCandidates = [
  "dev.hiconic.temporal.model.Date", "dev.hiconic.temporal.model.Time", "dev.hiconic.temporal.model.DateTime",
  "dev.hiconic.temporal.model.LocalDate", "dev.hiconic.temporal.model.LocalTime", "dev.hiconic.temporal.model.LocalDateTime",
  "com.braintribe.model.time.TimeSpan", "com.braintribe.model.time.TimeUnit",
  "com.braintribe.model.time.DateOffset", "com.braintribe.model.time.DateOffsetUnit",
  "com.braintribe.model.time.CalendarOffset", "com.braintribe.model.time.TimeZoneOffset",
];
function genericParts(signature: string): { container: string; arguments_: string[] } | undefined {
  const start = signature.indexOf("<");
  if (start < 0 || !signature.endsWith(">")) return;
  const inner = signature.slice(start + 1, -1);
  const arguments_: string[] = [];
  let depth = 0, from = 0;
  for (let index = 0; index < inner.length; index++) {
    if (inner[index] === "<") depth++;
    else if (inner[index] === ">") depth--;
    else if (inner[index] === "," && depth === 0) { arguments_.push(inner.slice(from, index).trim()); from = index + 1; }
  }
  arguments_.push(inner.slice(from).trim());
  return { container: shortType(signature.slice(0, start)), arguments_ };
}
const timeout = <T,>(promise: Promise<T>, ms: number, message: string): Promise<T> => new Promise((resolve, reject) => {
  const timer = window.setTimeout(() => reject(new Error(message)), ms);
  promise.then(value => { clearTimeout(timer); resolve(value); }, reason => { clearTimeout(timer); reject(reason); });
});

export function App() {
  let previewFrame: HTMLIFrameElement | undefined;
  let validationTimer: number | undefined;
  const [api, setApi] = createSignal<ExplateCaseSource>();
  const [serverApi, setServerApi] = createSignal<ExplateApi>();
  const [cases, setCases] = createSignal<ExplateUseCase[]>([]);
  const [catalogView, setCatalogView] = createSignal(true);
  const [selected, setSelected] = createSignal<ExplateUseCase>();
  const [caseEnvelope, setCaseEnvelope] = createSignal<ExplateCaseEnvelope>();
  const [views, setViews] = createSignal<View[]>([{ kind: "overview", title: "Overview" }]);
  const [active, setActive] = createSignal(0);
  const [source, setSource] = createSignal("");
  const [syntaxDialect, setSyntaxDialect] = createSignal<"classic" | "modern">("modern");
  const [html, setHtml] = createSignal("");
  const [sourceView, setSourceView] = createSignal<"template" | "input">("template");
  const [resultView, setResultView] = createSignal<"rendered" | "html">("rendered");
  const [docxBase64, setDocxBase64] = createSignal("");
  const [docxName, setDocxName] = createSignal("");
  const [pdfUrl, setPdfUrl] = createSignal("");
  const [type, setType] = createSignal<ExplateType>();
  const [functions, setFunctions] = createSignal<ExplateFunction[]>([]);
  const [filter, setFilter] = createSignal("");
  const [error, setError] = createSignal("");
  const [accessIssue, setAccessIssue] = createSignal<"session" | "role" | null>(null);
  const [diagnostics, setDiagnostics] = createSignal<ExplateDiagnostic[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [evaluationEngine, setEvaluationEngine] = createSignal<"server" | "browser">("server");
  const [phase, setPhase] = createSignal("Connecting to demo…");
  const [sidebarWidth, setSidebarWidth] = createSignal(260);
  const [mobileNavOpen, setMobileNavOpen] = createSignal(false);
  const [tryExpanded, setTryExpanded] = createSignal(false);
  const [sourcePercent, setSourcePercent] = createSignal(50);
  const [propertyNameWidth, setPropertyNameWidth] = createSignal(0);
  const [propertyTypeWidth, setPropertyTypeWidth] = createSignal(0);
  const [propertyDescriptionWidth, setPropertyDescriptionWidth] = createSignal(340);
  const [propertyPanelWidth, setPropertyPanelWidth] = createSignal(390);
  const [propertyFilter, setPropertyFilter] = createSignal("");
  const [language, setLanguage] = createSignal<Language>(detectLanguage());
  const [theme, setTheme] = createSignal<"dark" | "light">(localStorage.getItem("explate.theme") === "light" ? "light" : "dark");
  const [functionCategoryFilter, setFunctionCategoryFilter] = createSignal("all");
  const [modelFilter, setModelFilter] = createSignal("");
  const [modelTypes, setModelTypes] = createSignal<ExplateType[]>([]);
  const [languageTypeDetails, setLanguageTypeDetails] = createSignal<ExplateType[]>([]);
  const [caseLoad, setCaseLoad] = createSignal<{ caseId: string; status: "loading" | "ready" | "failed"; error?: string }>();
  const editorTypes = createMemo(() => [...modelTypes(), ...languageTypeDetails()]);
  const caseStates = new Map<string, { views: View[]; active: number; source: string; html: string; syntaxDialect: "classic" | "modern" }>();
  const playStates = new Map<string, { source: string; html: string; dialect: "classic" | "modern" }>();
  const catalogFilters = new Map<string, { text: string; category: string }>();
  const editorTypeCache = new Map<string, ExplateType>();
  const t = (key: string) => translate(language(), key);
  const functionDescription = (item: ExplateFunction) => localizedFunctionDescription(item, language());
  const functionGuide = (item: ExplateFunction) => localizedFunctionGuide(item, language());
  const translation = (useCase?: ExplateUseCase) => list<ExplateLocalizedText>(useCase?.translations)
    .find(item => item.language === language());
  const caseName = (useCase?: ExplateUseCase) => translation(useCase)?.name ?? useCase?.name ?? "";
  const caseDescription = (useCase?: ExplateUseCase) => translation(useCase)?.description ?? useCase?.description ?? "";
  function typeCategory(signature: string) {
    if (/^(list|set|map)</i.test(signature) && signature.includes("<")) return "collection";
    const reflected = editorTypes().find(item => item.signature === signature);
    if (reflected?.kind === "entity" || reflected?.kind === "enum") return reflected.kind;
    if (/(^|\.)((big)?decimal|number|integer|long|float|double|short|byte)$/i.test(signature)) return "number";
    if (/(date|time|instant|duration)$/i.test(signature)) return "date";
    if (/boolean$/i.test(signature)) return "boolean";
    if (/string$/i.test(signature)) return "text";
    return "scalar";
  }
  function TypeGlyph(props: { signature: string }) {
    const category = () => typeCategory(props.signature);
    return <span class={`type-glyph ${category()}`} aria-hidden="true">{
      category() === "collection" ? <ListTree size={13}/> : category() === "entity" ? <Boxes size={13}/> :
      category() === "enum" ? <ListOrdered size={14} strokeWidth={1.8}/> : category() === "number" ? <Hash size={13}/> :
      category() === "date" ? <CalendarDays size={13}/> : category() === "boolean" ? <CircleDot size={13}/> :
      category() === "text" ? <TypeIcon size={13}/> : <Code2 size={13}/>
    }</span>;
  }
  function TypeName(props: { signature: string; packageBelow?: boolean }) {
    const simple = () => shortType(props.signature);
    return <span class={`type-identity ${props.packageBelow ? "package-below" : ""}`}><span class="type-package" title={typePackage(props.signature)}>{props.signature.includes("<") ? "" : typePackage(props.signature)}</span><strong>{simple()}</strong></span>;
  }
  function TypeHeadingName(props: { signature: string; links: boolean }) {
    const generic = () => genericParts(props.signature);
    return <Show when={generic()} fallback={props.links
      ? <button class="type-heading-link" title={props.signature} onClick={() => open({ kind: "type", title: shortType(props.signature), signature: props.signature })}>{shortType(props.signature)}</button>
      : <>{shortType(props.signature)}</>}>
      {parts => <>{parts().container}&lt;<For each={parts().arguments_}>{(argument, index) => <>{index() > 0 ? ", " : ""}<TypeHeadingName signature={argument} links={props.links}/></>}</For>&gt;</>}
    </Show>;
  }
  function TypeHeadingSignature(props: { signature: string; nested?: boolean; links: boolean }) {
    const generic = () => genericParts(props.signature);
    return <Show when={generic()} fallback={props.nested && props.links
      ? <button class="type-heading-link" title={props.signature} onClick={() => open({ kind: "type", title: shortType(props.signature), signature: props.signature })}>{props.signature}</button>
      : <>{props.signature}</>}>
      {parts => <>{props.signature.slice(0, props.signature.indexOf("<"))}&lt;<For each={parts().arguments_}>{(argument, index) => <>{index() > 0 ? ", " : ""}<TypeHeadingSignature signature={argument} nested links={props.links}/></>}</For>&gt;</>}
    </Show>;
  }
  function TypeHeading(props: { signature: string; large?: boolean }) {
    return <div class={`type-heading ${props.large ? "large" : ""}`}><div class="type-heading-main"><TypeGlyph signature={props.signature}/><strong>{genericParts(props.signature) ? <TypeHeadingName signature={props.signature} links={Boolean(props.large)}/> : shortType(props.signature)}</strong></div><Show when={props.signature !== shortType(props.signature)}><span class="type-heading-signature" title={props.signature}><TypeHeadingSignature signature={props.signature} links={Boolean(props.large)}/></span></Show></div>;
  }
  function TypeReference(props: { signature: string }) {
    const generic = () => genericParts(props.signature);
    return <span class="type-reference"><TypeGlyph signature={props.signature}/><Show when={generic()} fallback={<button class="type-link" onClick={() => open({ kind: "type", title: shortType(props.signature), signature: props.signature })}>{shortType(props.signature)}</button>}>
      {parts => <><button class="type-link" title={props.signature} onClick={() => open({ kind: "type", title: parts().container, signature: props.signature })}>{parts().container.toLowerCase() === "map" ? t("mapFrom") : parts().container.toLowerCase() === "set" ? t("setOf") : parts().container.toLowerCase() === "list" ? t("listOf") : `${parts().container} ${t("of")}`}</button><TypeReference signature={parts().arguments_[0]}/><Show when={parts().arguments_.length === 2}><span>{t("mapTo")}</span><TypeReference signature={parts().arguments_[1]}/></Show></>}
    </Show></span>;
  }
  const current = createMemo(() => views()[active()]);
  const functionKey = (item: ExplateFunction) => `${item.kind}:${item.name}:${item.typeSignature}:${item.receiverType ?? "global"}:${item.operatorSymbol ?? "call"}`;
  const functionTitle = (item: ExplateFunction) => item.operatorSymbol ? `${item.operatorSymbol} (${item.name})` : item.name;
  const activeFunction = createMemo(() => current()?.kind === "function"
    ? functions().find(item => functionKey(item) === current().signature)
      ?? functions().find(item => item.typeSignature === current().signature) : undefined);
  const [functionType, setFunctionType] = createSignal<ExplateType>();
  const functionModelType = () => activeFunction()?.invocationType
    ?? (activeFunction()?.kind === "member" ? undefined : activeFunction()?.typeSignature);
  createEffect(() => {
    const signature = functionModelType();
    const caseId = selected()?.useCaseId;
    const source = api();
    setFunctionType(undefined);
    if (!signature || !caseId || !source) return;
    let active = true;
    void source.type(caseId, signature).then(result => {
      if (active) setFunctionType(result);
    }).catch(() => { /* An older archive may not contain the invocation type. */ });
    onCleanup(() => { active = false; });
  });
  const activeArguments = createMemo(() => {
    const item = activeFunction();
    const order = list<string>(item?.positionalArguments);
    return list<ExplateProperty>(functionType()?.properties?.length ? functionType()?.properties : item?.arguments_).sort((left, right) => {
      const a = order.indexOf(left.name), b = order.indexOf(right.name);
      return a < 0 && b < 0 ? left.name.localeCompare(right.name)
        : a < 0 ? 1 : b < 0 ? -1 : a - b;
    });
  });
  const positionalIndex = (name: string) => list<string>(activeFunction()?.positionalArguments).indexOf(name);
  const playExamples = (mode: "source" | "visual"): PlayExample[] => {
    const useCase = selected();
    if (!useCase) return [];
    if (mode === "visual") return [{ id: "default", title: t("useCaseExample"), dialect: "modern",
      source: useCase.visualExampleTemplate ?? "<article><h1>Template</h1><p>Text</p></article>" }];
    const modern: PlayExample[] = [
      { id: "strings", title: t("exampleStrings"), dialect: "modern", source: `<article>\n  <h2>Strings</h2>\n  <p>Literal: ${'${"Hello, " + "world!"}'}</p>\n  <p>Number: ${'${"Items: " + 3}'}</p>\n  <p>Function: ${'${concat("Hello", " ", "Ada")}'}</p>\n</article>` },
      { id: "blocks", title: t("exampleBlocks"), dialect: "modern", source: `<article>\n  <p>${'${const label = "Order"; label + " ready"}'}</p>\n  <p>${'${3 > 2 ? "yes" : "no"}'}</p>\n</article>` },
      { id: "loops", title: t("exampleLoops"), dialect: "modern", source: `<article>\n  <p>Names: %{ foreach (const word of list<string>["Ada", "Grace"]) { emit(word + " "); } }</p>\n</article>` },
      { id: "literals", title: t("exampleLiterals"), dialect: "modern", source: `<article>\n  <p>List: ${'${const labels: list<string> = ["draft", "ready"]; labels[1]}'}</p>\n  <p>Map: ${'${const prices: map<string, integer> = { "book": 12, "pen": 3 }; prices["pen"]}'}</p>\n</article>` },
    ];
    return [
      { id: "default", title: t("useCaseExample"), source: useCase.exampleTemplate ?? "", dialect: "modern" as const },
      ...modern,
      ...functions().filter(item => item.exampleTemplate).map(item => ({
        id: `function:${functionKey(item)}`, title: `${t(item.kind === "instruction" ? "instructions" : item.kind === "declaration" ? "declarations" : item.kind === "member" ? "functions" : "languageElements")} · ${item.name}`,
        source: item.exampleTemplate!, dialect: "modern" as const,
      })),
    ];
  };

  onMount(() => { void initialize(); window.addEventListener("popstate", restoreRoute); });
  onCleanup(() => { window.removeEventListener("popstate", restoreRoute); if (validationTimer) clearTimeout(validationTimer); if (pdfUrl()) URL.revokeObjectURL(pdfUrl()); });
  createEffect(() => { html(); theme(); queueMicrotask(updatePreview); });
  function updatePreview() {
    const doc = previewFrame?.contentDocument;
    if (!doc?.body) return;
    doc.documentElement.dataset.theme = theme();
    doc.body.innerHTML = html();
  }
  onMount(() => { document.documentElement.dataset.theme = theme(); document.documentElement.lang = language(); });
  function changeTheme(value: "dark" | "light") { setTheme(value); localStorage.setItem("explate.theme", value); document.documentElement.dataset.theme = value; }
  function changeLanguage(value: Language) { setLanguage(value); localStorage.setItem("explate.language", value); document.documentElement.lang = value; }

  async function initialize() {
    try {
      setPhase("Connecting to demo…");
      const staticSource = await StaticCaseSource.openIfPresent();
      if (staticSource) {
        setApi(staticSource); setEvaluationEngine("browser");
      } else {
        let client: ExplateApi;
        try { client = await connect(); }
        catch { setPhase(t("openArchive")); return; }
        setServerApi(client); setApi(client);
      }
      setPhase("Loading use cases…");
      const catalog = await api()!.catalog();
      setPhase("Preparing example…");
      const available = list<ExplateUseCase>(catalog.useCases);
      setCases(available);
      const requested = new URLSearchParams(location.search).get("case");
      const requestedCase = available.find(item => item.useCaseId === requested);
      if (requestedCase) {
        await choose(requestedCase, false);
        restoreViewFromUrl();
      } else setCatalogView(true);
    } catch (caught) { fail(caught); }
  }

  async function openArchive(file?: File) {
    if (!file) return;
    try {
      setPhase(t("loadingArchive"));
      const source = await ArchiveCaseSource.open(file);
      const catalog = await source.catalog();
      setSelected(undefined); setCaseLoad(undefined); setApi(source); setCases(list(catalog.useCases));
      setEvaluationEngine("browser"); setViews([{ kind: "overview", title: "Overview" }]); setActive(0);
      goToCases(true);
    } catch (caught) { fail(caught); }
  }

  async function switchToServer() {
    const source = serverApi();
    if (!source) return;
    try {
      const catalog = await source.catalog();
      setSelected(undefined); setCaseLoad(undefined); setApi(source); setCases(list(catalog.useCases));
      setEvaluationEngine("server"); setViews([{ kind: "overview", title: "Overview" }]); setActive(0);
      goToCases(true);
    } catch (caught) { fail(caught); }
  }

  async function downloadArchive(caseId?: string) {
    const staticUrl = caseId && api()?.archiveDownloadUrl?.(caseId);
    if (staticUrl) {
      const link = document.createElement("a"); link.href = staticUrl; link.download = `${caseId}.zip`; link.click();
      return;
    }
    const source = serverApi();
    if (!source) return;
    try {
      const result = await source.archive(caseId ? [caseId] : []);
      const bytes = Uint8Array.from(atob(result.zipBase64), character => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const link = document.createElement("a"); link.href = url; link.download = result.fileName;
      link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (caught) { fail(caught); }
  }

  async function choose(useCase: ExplateUseCase, push = true) {
    const previous = selected();
    setCatalogView(false);
    if (previous?.useCaseId === useCase.useCaseId) { if (push) updateRoute(); return; }
    savePlay();
    if (previous && (current()?.kind === "functions" || current()?.kind === "instructions" || current()?.kind === "declarations"))
      catalogFilters.set(`${previous.useCaseId}:${current().kind}`, { text: filter(), category: functionCategoryFilter() });
    if (previous) caseStates.set(previous.useCaseId, { views: views(), active: active(), source: source(), html: html(), syntaxDialect: syntaxDialect() });
    const saved = caseStates.get(useCase.useCaseId);
    editorTypeCache.clear();
    setSelected(useCase); setCaseLoad({ caseId: useCase.useCaseId, status: "loading" }); setCaseEnvelope(undefined); setSource(saved?.source ?? useCase.exampleTemplate ?? ""); setHtml(saved?.html ?? ""); setSyntaxDialect("modern"); setType(undefined); setFunctions([]); setModelTypes([]); setLanguageTypeDetails([]); setBusy(false);
    setDocxBase64(""); setDocxName(""); if (pdfUrl()) URL.revokeObjectURL(pdfUrl()); setPdfUrl("");
    setViews(saved?.views ?? [{ kind: "overview", title: "Overview" }]); setActive(saved?.active ?? 0); setError(""); setDiagnostics([]);
    const restoredKind = current()?.kind;
    const restoredFilter = catalogFilters.get(`${useCase.useCaseId}:${restoredKind}`);
    setFilter(restoredFilter?.text ?? ""); setFunctionCategoryFilter(restoredFilter?.category ?? "all");
    if (push) updateRoute();
    setPhase("Loading models…");
    try {
      await deployCaseModels(await api()!.models(useCase.useCaseId));
      const envelope = await api()!.envelope(useCase.useCaseId);
      if (selected()?.useCaseId !== useCase.useCaseId) return;
      setCaseEnvelope(envelope);
      setFunctions(list<ExplateFunction>(envelope.functions?.functions));
      void Promise.all([loadModelTypes(useCase), loadLanguageTypes(useCase)]).then(() => {
        if (selected()?.useCaseId === useCase.useCaseId) setCaseLoad({ caseId: useCase.useCaseId, status: "ready" });
      }).catch(caught => {
        if (selected()?.useCaseId === useCase.useCaseId) {
          const message = `${t("model")}: ${caught instanceof Error ? caught.message : String(caught)}`;
          setCaseLoad({ caseId: useCase.useCaseId, status: "failed", error: message });
          fail(new Error(message));
        }
      });
    } catch (caught) {
      if (selected()?.useCaseId === useCase.useCaseId) {
        const message = `${t("model")}: ${caught instanceof Error ? caught.message : String(caught)}`;
        setCaseLoad({ caseId: useCase.useCaseId, status: "failed", error: message });
        fail(new Error(message));
      }
      return;
    }
    if (current()?.kind === "type") void loadType(current().signature!);
    if (!saved) setTryExpanded(false);
  }

  function updateRoute(replace = false) {
    const chosen = selected();
    if (!chosen) return;
    const view = current();
    const url = new URL(location.href);
    url.searchParams.set("case", chosen.useCaseId);
    url.searchParams.set("view", view?.kind ?? "play");
    for (const key of ["type", "path", "example"]) url.searchParams.delete(key);
    if (view?.kind === "play" && view.signature) url.searchParams.set("example", view.signature);
    else if (view?.signature) url.searchParams.set("type", view.signature);
    if (view?.kind === "play" && view.mode === "visual") url.searchParams.set("mode", "visual");
    else url.searchParams.delete("mode");
    if (view?.path) url.searchParams.set("path", view.path);
    const state = { caseId: chosen.useCaseId, view: view && { kind: view.kind, title: view.title, mode: view.mode,
      signature: view.signature, path: view.path, trail: view.trail,
      property: view.property && { name: view.property.name, typeSignature: view.property.typeSignature, declaringType: view.property.declaringType,
        storageTypeSignature: view.property.storageTypeSignature,
        description: view.property.description, mandatory: view.property.mandatory,
        timeZoneless: view.property.timeZoneless, temporalType: view.property.temporalType } } };
    if (replace) history.replaceState(state, "", url);
    else history.pushState(state, "", url);
  }

  function goToCases(replace = false) {
    if (catalogView() && !replace) return;
    setMobileNavOpen(false);
    setCatalogView(true);
    const url = new URL(location.href);
    for (const key of ["case", "view", "type", "path", "example", "mode"]) url.searchParams.delete(key);
    if (replace) history.replaceState({ catalog: true }, "", url);
    else history.pushState({ catalog: true }, "", url);
  }

  async function showGuide() {
    if (catalogView()) {
      const useCase = selected() ?? cases()[0];
      if (useCase) await choose(useCase);
      else {
        setViews([{ kind: "guide", title: t("guide") }]);
        setActive(0);
        setCatalogView(false);
        return;
      }
    }
    open({ kind: "guide", title: t("guide") });
  }

  function restoreViewFromUrl() {
    const params = new URLSearchParams(location.search);
    const saved = history.state?.caseId === selected()?.useCaseId ? history.state?.view as View | undefined : undefined;
    const kind = params.get("view") as View["kind"] | null;
    const view = saved ?? (kind ? { kind, title: kind === "type" ? shortType(params.get("type") ?? "")
      : kind === "play" ? t(params.get("mode") === "visual" ? "htmlVisual" : "htmlText") : kind,
      mode: kind === "play" ? (params.get("mode") === "visual" ? "visual" as const : "source" as const) : undefined,
      signature: (kind === "play" ? params.get("example") : params.get("type")) ?? undefined,
      path: params.get("path") ?? undefined } : undefined);
    if (!view || (view.kind === "type" && !view.signature)) return;
    open(view, false);
    if (view.kind === "type" && view.path && !view.trail)
      void hydratePathView(view).then(hydrated => {
        if (hydrated && current()?.path === view.path) replaceView(hydrated, false);
      });
  }

  async function hydratePathView(view: View): Promise<View | undefined> {
    if (!api() || !selected() || !view.path?.startsWith("input")) return;
    const useCaseId = selected()!.useCaseId;
    const parts = view.path.split(".");
    let signature = selected()!.inputType;
    const trail: Crumb[] = [{ label: "input", signature, path: "input" }];
    let property: ExplateProperty | undefined;
    for (let index = 1; index < parts.length; index++) {
      const owner = await api()!.type(useCaseId, targetType(signature));
      if (selected()?.useCaseId !== useCaseId) return;
      property = list<ExplateProperty>(owner.properties).find(item => item.name === parts[index]);
      if (!property) return;
      signature = property.typeSignature;
      trail.push({ label: parts[index], signature, path: parts.slice(0, index + 1).join("."), property });
    }
    return { ...view, signature, trail, property };
  }

  function restoreRoute() {
    const params = new URLSearchParams(location.search);
    if (!params.has("case")) { setCatalogView(true); return; }
    const chosen = cases().find(item => item.useCaseId === params.get("case"));
    if (chosen) {
      setCatalogView(false);
      if (chosen.useCaseId !== selected()?.useCaseId) { void choose(chosen, false).then(restoreViewFromUrl); return; }
    }
    restoreViewFromUrl();
  }

  async function loadModelTypes(useCase: ExplateUseCase) {
    if (!api()) return;
    const seen = new Set<string>();
    const queue = [useCase.inputType];
    const found: ExplateType[] = [];
    while (queue.length && found.length < 60 && selected()?.useCaseId === useCase.useCaseId) {
      const signature = targetType(queue.shift()!);
      if (seen.has(signature)) continue;
      seen.add(signature);
      try {
        const item = await api()!.type(useCase.useCaseId, signature);
        if (item.kind === "entity" || item.kind === "enum") {
          found.push(item);
          if (found.length === 1 && selected()?.useCaseId === useCase.useCaseId) setModelTypes([...found]);
        }
        for (const property of list<ExplateProperty>(item.properties)) {
          const next = targetType(property.typeSignature);
          if (!seen.has(next) && next.includes(".")) queue.push(next);
        }
      } catch (caught) {
        if (signature === useCase.inputType) throw caught;
        // A referenced type can belong to a dependency outside the selected input model.
      }
    }
    if (selected()?.useCaseId === useCase.useCaseId) setModelTypes(found.sort((a, b) => a.name.localeCompare(b.name)));
  }

  async function loadLanguageTypes(useCase: ExplateUseCase) {
    if (!api()) return;
    const types = await Promise.all(temporalLanguageTypeCandidates.map(signature => api()!.type(useCase.useCaseId, signature).catch(() => undefined)));
    if (selected()?.useCaseId === useCase.useCaseId) setLanguageTypeDetails(types.filter((type: ExplateType | undefined): type is ExplateType => Boolean(type)));
  }

  function open(view: View, push = true) {
    setMobileNavOpen(false);
    if (view.kind === "play" || view.kind === "document") setTryExpanded(true);
    if (view.kind === "play") {
      const mode = view.mode ?? "source";
      const example = view.example ?? playExamples(mode).find(item => item.id === (view.signature ?? "default")) ?? playExamples(mode)[0];
      view = { ...view, mode, title: view.signature && view.signature !== "default" ? example?.title ?? view.title : view.title,
        signature: example?.id ?? "default", example };
    }
    const existing = views().findIndex(item => item.kind === view.kind && item.mode === view.mode && item.signature === view.signature && item.path === view.path);
    if (existing >= 0) activate(existing);
    else { const index = views().length; setViews(items => [...items, view]); activate(index); }
    if (view.kind === "type") void loadType(view.signature!);
    if (push) updateRoute();
  }

  function openCatalog(kind: "functions" | "members" | "instructions" | "declarations") {
    if (current()?.kind !== kind) {
      setFilter("");
      setFunctionCategoryFilter("all");
    }
    open({ kind, title: t(kind === "members" ? "functions" : kind === "functions" ? "languageElements" : kind) });
  }

  function openInputType() {
    const signature = selected()?.inputType;
    if (signature) open({ kind: "type", title: "input", signature, path: "input", trail: [{ label: "input", signature, path: "input" }] });
  }

  function playKey(view: View) { return `${selected()?.useCaseId}:${view.mode ?? "source"}:${view.signature ?? "default"}`; }
  function savePlay() {
    const view = current();
    if (view?.kind === "play") playStates.set(playKey(view), { source: source(), html: html(), dialect: syntaxDialect() });
  }
  function activate(index: number) {
    if (index === active()) return;
    const previousKind = current()?.kind;
    savePlay();
    if ((previousKind === "functions" || previousKind === "instructions" || previousKind === "declarations") && selected())
      catalogFilters.set(`${selected()!.useCaseId}:${previousKind}`, { text: filter(), category: functionCategoryFilter() });
    setActive(index);
    const view = views()[index];
    if ((view?.kind === "functions" || view?.kind === "instructions" || view?.kind === "declarations") && selected()) {
      const restored = catalogFilters.get(`${selected()!.useCaseId}:${view.kind}`);
      setFilter(restored?.text ?? "");
      setFunctionCategoryFilter(restored?.category ?? "all");
    }
    if (view?.kind === "play") {
      const saved = playStates.get(playKey(view));
      setSource(saved?.source ?? view.example?.source ?? playExamples(view.mode ?? "source")[0]?.source ?? "");
      setSyntaxDialect("modern");
      setHtml(saved?.html ?? "");
      setError(""); setDiagnostics([]);
    }
  }

  function replaceView(view: View, push = true) {
    setViews(items => items.map((item, index) => index === active() ? view : item));
    if (view.kind === "type") void loadType(view.signature!);
    if (push) updateRoute();
  }

  async function loadType(signature: string) {
    if (!api() || !selected()) return;
    setType(undefined);
    try { setType(await api()!.type(selected()!.useCaseId, signature)); }
    catch (caught) { fail(caught); }
  }
  async function resolveEditorType(signature: string) {
    const cached = editorTypeCache.get(signature);
    if (cached) return cached;
    if (!selected() || !api()) throw new Error("No use case selected");
    const result = await api()!.type(selected()!.useCaseId, signature);
    editorTypeCache.set(signature, result);
    if (!editorTypes().some(item => item.signature === signature)) setLanguageTypeDetails(items => [...items, result]);
    return result;
  }

  function jumpToType(signature: string) {
    open({ kind: "type", title: shortType(signature), signature });
  }

  function followProperty(property: ExplateProperty) {
    const path = current().kind === "type" && current().path ? `${current().path}.${property.name}` : undefined;
    const trail = path ? [...(current().trail ?? []), { label: property.name, signature: property.typeSignature, path, property }] : undefined;
    replaceView({ kind: "type", title: property.name, signature: property.typeSignature, path, trail, property });
  }

  async function jumpToPath(path: string) {
    const parts = path.split(".");
    if (parts[0] !== "input" || !selected()) return;
    let signature = selected()!.inputType;
    const trail: Crumb[] = [{ label: "input", signature, path: "input" }];
    let propertyDetails: ExplateProperty | undefined;
    for (let index = 1; index < parts.length; index++) {
      const ownerType = targetType(signature);
      const owner = modelTypes().find(item => item.signature === ownerType)
        ?? await resolveEditorType(ownerType).catch(() => undefined);
      const property = list<ExplateProperty>(owner?.properties).find(item => item.name === parts[index]);
      if (!property) return;
      signature = property.typeSignature;
      propertyDetails = property;
      trail.push({ label: parts[index], signature, path: parts.slice(0, index + 1).join("."), property });
    }
    open({ kind: "type", title: parts.at(-1)!, signature, path, trail, property: propertyDetails });
  }

  function jumpToFunction(signature: string, name?: string, kind?: string) {
    const item = functions().find(candidate => candidate.typeSignature === signature
      && (!name || candidate.name === name) && (!kind || candidate.kind === kind));
    if (item) open({ kind: "function", title: functionTitle(item), signature: functionKey(item) });
  }

  function close(index: number) {
    if (index === 0) return;
    const wasActive = index === active();
    if (wasActive) savePlay();
    setViews(items => items.filter((_, position) => position !== index));
    if (active() >= index) {
      setActive(Math.max(0, active() - 1));
      if (wasActive && current()?.kind === "play") {
        const view = current(); const saved = playStates.get(playKey(view));
        setSource(saved?.source ?? view.example?.source ?? "");
        setHtml(saved?.html ?? ""); setSyntaxDialect("modern");
      }
    }
    updateRoute();
  }

  async function evaluate() {
    if (!selected() || (evaluationEngine() === "server" && !api())) return;
    if (validationTimer) clearTimeout(validationTimer);
    const useCaseId = selected()!.useCaseId;
    const template = source();
    const engine = evaluationEngine();
    setBusy(true); setError(""); setDiagnostics([]); setHtml("");
    try { const result = engine === "browser" ? await (async () => {
        const local = await evaluateInBrowser(template, selected()!, editorTypes(), false, syntaxDialect(), functions(), caseEnvelope(), api()!);
        if (local.reason) throw new ExplateRequestError(local.reason, local.diagnostics);
        return local.html ?? "";
      })() : (await timeout(api()!.html(useCaseId, template, syntaxDialect()), 20000, t("timeout"))).generatedHtml;
      if (selected()?.useCaseId === useCaseId && source() === template && evaluationEngine() === engine) setHtml(result); }
    catch (caught) { if (selected()?.useCaseId === useCaseId && source() === template && evaluationEngine() === engine) fail(caught); }
    finally { if (selected()?.useCaseId === useCaseId) setBusy(false); }
  }

  function editSource(value: string) {
    setSource(value); setError(""); setDiagnostics([]);
    if (validationTimer) clearTimeout(validationTimer);
    const useCaseId = selected()?.useCaseId;
    const dialect = syntaxDialect();
    const engine = evaluationEngine();
    if (!useCaseId || (engine === "server" && !api())) return;
    validationTimer = window.setTimeout(async () => {
      if (selected()?.useCaseId !== useCaseId || source() !== value || syntaxDialect() !== dialect || evaluationEngine() !== engine) return;
      try {
        if (engine === "browser") {
          const local = await evaluateInBrowser(value, selected()!, editorTypes(), true, dialect);
          if (local.reason) throw new ExplateRequestError(local.reason, local.diagnostics);
        } else await api()!.validate(useCaseId, value, dialect);
        if (selected()?.useCaseId === useCaseId && source() === value && evaluationEngine() === engine) setDiagnostics([]);
      } catch (caught) {
        if (selected()?.useCaseId === useCaseId && source() === value && evaluationEngine() === engine)
          setDiagnostics(caught instanceof ExplateRequestError ? caught.diagnostics : []);
      }
    }, 750);
  }

  async function selectDocument(file?: File) {
    if (!file) return;
    setError("");
    if (!file.name.toLowerCase().endsWith(".docx") || file.size > 5_000_000) { setError(t("invalidDocument")); return; }
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file);
    });
    setDocxBase64(data.slice(data.indexOf(",") + 1)); setDocxName(file.name);
    if (pdfUrl()) URL.revokeObjectURL(pdfUrl()); setPdfUrl("");
  }

  async function evaluateDocument() {
    if (!api() || !selected() || !docxBase64()) return;
    const useCaseId = selected()!.useCaseId;
    setBusy(true); setError("");
    try {
      const result = await timeout(api()!.document(useCaseId, docxBase64()), 30000, t("timeout"));
      if (selected()?.useCaseId !== useCaseId) return;
      const binary = atob(result.pdfBase64);
      const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      if (pdfUrl()) URL.revokeObjectURL(pdfUrl()); setPdfUrl(url);
    } catch (caught) { if (selected()?.useCaseId === useCaseId) fail(caught); }
    finally { if (selected()?.useCaseId === useCaseId) setBusy(false); }
  }

  function fail(caught: unknown) {
    const message = caught instanceof Error ? caught.message : String(caught);
    setAccessIssue(/MissingSession|MissingCredentials|AuthenticationFailure|SessionNotFound|SessionExpired|Unauthorized|401/i.test(message) ? "session"
      : /Insufficient priviledges|Insufficient privileges|Forbidden|RequiredRole|403/i.test(message) ? "role" : null);
    setError(message);
    setDiagnostics(caught instanceof ExplateRequestError ? caught.diagnostics : []);
  }
  function platformLoginUrl() {
    const config = serverApi()?.config;
    if (!config) return undefined;
    const url = new URL(config.loginUrl ?? `${config.servicesUrl.replace(/\/$/, "")}/login`, window.location.origin);
    url.searchParams.set("continue", `${window.location.pathname}${window.location.search}${window.location.hash}`);
    return url.toString();
  }
  function drag(event: PointerEvent, move: (distance: number) => void) {
    event.preventDefault();
    const start = event.clientX;
    const onMove = (current: globalThis.PointerEvent) => move(current.clientX - start);
    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      document.body.classList.remove("resizing");
    };
    document.body.classList.add("resizing");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd, { once: true });
  }
  function resizeSidebar(event: PointerEvent) {
    const initial = sidebarWidth();
    drag(event, distance => setSidebarWidth(Math.min(430, Math.max(190, initial + distance))));
  }
  function resizePlay(event: PointerEvent) {
    const grid = (event.currentTarget as HTMLElement | null)?.parentElement;
    if (!grid) return;
    const initial = sourcePercent();
    const width = grid.clientWidth;
    drag(event, distance => setSourcePercent(Math.min(75, Math.max(25, initial + distance / width * 100))));
  }
  function resizeProperty(event: PointerEvent, column: "name" | "type" | "description") {
    const measured = (event.currentTarget as HTMLElement).parentElement?.getBoundingClientRect().width ?? 0;
    const initial = column === "name" ? propertyNameWidth() || measured : column === "type" ? propertyTypeWidth() || measured : propertyDescriptionWidth();
    drag(event, distance => {
      const width = Math.min(700, Math.max(column === "description" ? 160 : 120, initial + distance));
      if (column === "name") setPropertyNameWidth(width);
      else if (column === "type") setPropertyTypeWidth(width);
      else setPropertyDescriptionWidth(width);
    });
  }
  function resizePropertyPanel(event: PointerEvent) {
    const initial = propertyPanelWidth();
    drag(event, distance => setPropertyPanelWidth(Math.min(680, Math.max(270, initial + distance))));
  }
  const filteredProperties = createMemo(() => list<ExplateProperty>(type()?.properties).filter(item =>
    `${item.name} ${item.typeSignature} ${item.description ?? ""}`.toLowerCase().includes(propertyFilter().toLowerCase())));
  const catalogFunctions = createMemo(() => functions().filter(item =>
    item.kind === (current()?.kind === "instructions" ? "instruction" : current()?.kind === "declarations" ? "declaration" : current()?.kind === "members" ? "member" : "function")));
  const visibleFunctions = createMemo(() => catalogFunctions().filter(item =>
    `${item.operatorSymbol ?? ""} ${item.name} ${item.kind} ${item.receiverType ?? ""} ${functionDescription(item) ?? ""}`.toLowerCase().includes(filter().toLowerCase())));
  const functionCategory = (item: ExplateFunction) => {
    const modeled = item.category;
    if (modeled) return modeled;
    const name = item.name.toLowerCase();
    if (/for.each|repeat|while|loop/.test(name)) return "loops";
    if (/^if$|else|when|condition|switch/.test(name)) return "conditions";
    if (/compare|equal|greater|less|match|contains/.test(name)) return "comparisons";
    if (/^(and|or|not|xor)$/.test(name)) return "logic";
    if (/add|subtract|multiply|divide|modulo|round|sum/.test(name) && item.kind === "function") return "arithmetic";
    if (/add|remove|clear|list|set|map|filter|sort|size/.test(name)) return "collections";
    return "other";
  };
  const categories = ["control", "dateTime", "arithmetic", "textOperations", "formatting", "escaping", "collections", "collectionRead", "collectionEdit", "resources", "logic", "loops", "conditions", "comparisons", "output", "template", "operators", "unaryOperators", "binaryOperators", "ternaryOperators", "other"];
  const functionCategories = (item: ExplateFunction) => {
    const modeled = list<string>(item.categories);
    return modeled.length ? modeled : [functionCategory(item)];
  };
  const availableCategories = createMemo(() => {
    const rank = (category: string) => {
      const position = categories.indexOf(category);
      return position < 0 ? categories.length : position;
    };
    return [...new Set(catalogFunctions().flatMap(functionCategories))]
      .sort((left, right) => rank(left) - rank(right) || left.localeCompare(right));
  });
  const filteredFunctions = createMemo(() => visibleFunctions().filter(item =>
    functionCategoryFilter() === "all" || functionCategories(item).includes(functionCategoryFilter())));
  const filteredModelTypes = createMemo(() => modelTypes().filter(item =>
    `${item.signature} ${item.description ?? ""}`.toLowerCase().includes(modelFilter().toLowerCase())));

  return <main>
    <header><button class="brand brand-button" aria-label={t("backToCases")} onClick={() => goToCases()}><span class="brand-mark"><Braces size={22} strokeWidth={2.2}/></span><strong>Explate</strong></button>
      <nav class="header-context"><Show when={!catalogView() && selected()}>{useCase => <><button onClick={() => goToCases()}>{t("backToCases")}</button><ChevronRight size={15}/><strong>{caseName(useCase())}</strong></>}</Show></nav>
      <Show when={!catalogView() && selected()}><button class="subtle icon-button mobile-nav-toggle" aria-label={t("explore")} aria-expanded={mobileNavOpen()} onClick={() => setMobileNavOpen(value => !value)}><Menu size={19}/></button></Show>
      <StyledSelect class="header-select" label={t("language")} value={language()} options={Object.entries(languages).map(([value, label]) => ({ value, label }))} onChange={value => changeLanguage(value as Language)}/>
      <button class="subtle icon-button theme-toggle" aria-label={t("theme")} title={theme() === "dark" ? t("light") : t("dark")} onClick={() => changeTheme(theme() === "dark" ? "light" : "dark")}>{theme() === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</button>
      <button class="subtle icon-button" onClick={() => void showGuide()}><BookOpen size={16}/>{t("guide")}</button>
    </header>
    <Show when={!catalogView() && caseLoad()?.status === "failed" && !accessIssue()}><div class="error" role="alert"><strong>{t("error")}</strong><span>{caseLoad()?.error}</span></div></Show>
    <Show when={error() && caseLoad()?.status !== "failed" && !accessIssue()}><div class="error"><strong>{t("error")}</strong><span>{error()}</span><button aria-label="Dismiss error" onClick={() => setError("")}><X size={17}/></button></div></Show>
    <Show when={accessIssue()}>{issue => <div class="access-overlay" role="dialog" aria-modal="true" aria-live="polite"><div class="access-card"><h2>{t(issue() === "session" ? "sessionRequired" : "accessDenied")}</h2><p>{t(issue() === "session" ? "sessionRequiredHelp" : "accessDeniedHelp")}</p><small>{error()}</small><div class="access-actions"><button onClick={() => { setAccessIssue(null); setError(""); void initialize(); }}>{t("retry")}</button><Show when={platformLoginUrl()}>{url => <a class="login" href={url()}>{t("platformLogin")}</a>}</Show></div></div></div>}</Show>
    <Show when={!catalogView()} fallback={<section class="case-library">
      <div class="case-library-heading"><div><h1>{t("caseLibrary")}</h1></div><div class="case-library-actions">
        <label class="subtle icon-button upload-label"><Upload size={16}/>{t("openArchive")}<input type="file" accept=".zip,application/zip" onChange={event => void openArchive(event.currentTarget.files?.[0])}/></label>
        <Show when={serverApi() && api()?.kind === "archive"}><button class="subtle icon-button" onClick={() => void switchToServer()}>{t("serverSource")}</button></Show>
        <Show when={serverApi() && api()?.kind === "api" && cases().length > 1}><button class="subtle icon-button" onClick={() => void downloadArchive()}><Download size={16}/>{t("downloadAllArchives")}</button></Show>
      </div></div>
      <Show when={cases().length} fallback={<div class="case-library-empty"><Boxes size={30}/><span>{phase() === t("openArchive") ? t("noCases") : phase()}</span></div>}>
        <div class="case-library-grid"><For each={cases()}>{useCase => <article class="case-library-card">
          <button class="case-library-open" onClick={() => void choose(useCase)}><span class="case-library-icon">{useCase.useCaseId === "travel-itinerary" ? <CalendarDays size={23}/> : useCase.projectionType?.toLowerCase().includes("word") ? <FileText size={23}/> : <FileCode2 size={23}/>}</span><strong>{caseName(useCase)}</strong><p>{caseDescription(useCase)}</p><span class="case-library-enter">{t("openCase")} <ChevronRight size={15}/></span></button>
          <Show when={api()?.kind === "api" || api()?.archiveDownloadUrl?.(useCase.useCaseId)}><button class="case-library-download" aria-label={`${t("downloadArchive")}: ${caseName(useCase)}`} title={t("downloadArchive")} onClick={() => void downloadArchive(useCase.useCaseId)}><Download size={16}/></button></Show>
        </article>}</For></div>
      </Show>
    </section>}>
    <section class={`workspace ${mobileNavOpen() ? "mobile-nav-open" : ""} ${!selected() ? "guide-only" : ""}`}>
      <Show when={mobileNavOpen()}><button class="mobile-nav-backdrop" aria-label={t("backToCases")} onClick={() => setMobileNavOpen(false)}/></Show>
      <aside style={`width:${sidebarWidth()}px`}><h2>{selected() ? caseName(selected()) : phase()}</h2>
        <button class="aside-action" onClick={() => open({ kind: "overview", title: t("overview") })} disabled={!selected()}><LayoutGrid size={17}/>{t("overview")} <ChevronRight class="trailing" size={16}/></button>
        <div class="aside-section-label">{t("explore")}</div>
        <button class="aside-action" onClick={openInputType} disabled={!selected()}><ListTree size={17}/>{t("inputType")} <ChevronRight class="trailing" size={16}/></button>
        <button class="aside-action" onClick={() => open({ kind: "model", title: t("model") })} disabled={!selected()}><ListTree size={17}/>{t("model")} <span class="count trailing">{modelTypes().length}</span></button>
        <button class="aside-action" onClick={() => openCatalog("functions")} disabled={!selected()}><Braces size={17}/>{t("languageElements")} <span class="count trailing">{functions().filter(item => item.kind === "function").length}</span></button>
        <button class="aside-action" onClick={() => openCatalog("members")} disabled={!selected()}><Boxes size={17}/>{t("functions")} <span class="count trailing">{functions().filter(item => item.kind === "member").length}</span></button>
        <button class="aside-action" onClick={() => openCatalog("instructions")} disabled={!selected()}><ListTree size={17}/>{t("instructions")} <span class="count trailing">{functions().filter(item => item.kind === "instruction").length}</span></button>
        <button class="aside-action" onClick={() => openCatalog("declarations")} disabled={!selected()}><Code2 size={17}/>{t("declarations")} <span class="count trailing">{functions().filter(item => item.kind === "declaration").length}</span></button>
        <button class="aside-action" onClick={() => open({ kind: "forms", title: t("templateForms") })}><Braces size={17}/>{t("templateForms")} <ChevronRight class="trailing" size={16}/></button>
        <button class="aside-action" onClick={() => open({ kind: "defaults", title: t("defaults") })} disabled={!selected()}><Tags size={17}/>{t("defaults")}</button>
        <button class="aside-action try-toggle" aria-expanded={tryExpanded()} onClick={() => setTryExpanded(value => !value)} disabled={!selected()}><Play size={17}/>{t("try")}<ChevronDown class={`trailing ${tryExpanded() ? "expanded" : ""}`} size={16}/></button>
        <Show when={tryExpanded()}><div class="aside-submenu">
          <button class="aside-action" onClick={() => open({ kind: "play", mode: "source", title: t("htmlText") })}><Code2 size={17}/>{t("htmlText")}</button>
          <button class="aside-action" onClick={() => open({ kind: "play", mode: "visual", title: t("htmlVisual") })}><Sparkles size={17}/>{t("htmlVisual")}</button>
          <Show when={selected()?.documentPreviewAvailable}><button class="aside-action" onClick={() => open({ kind: "document", title: t("docx") })}><FileText size={17}/>{t("docx")}</button></Show>
        </div></Show>
        <Show when={selected() && (api()?.kind === "api" || api()?.archiveDownloadUrl?.(selected()!.useCaseId))}><div class="aside-utilities"><button class="aside-action" onClick={() => void downloadArchive(selected()!.useCaseId)}><Download size={17}/>{t("downloadArchive")}</button></div></Show>
      </aside>
      <div class="splitter sidebar-splitter" role="separator" aria-label="Resize navigation" aria-orientation="vertical" onPointerDown={resizeSidebar}/>
      <section class="content">
        <div class="tabs"><For each={views()}>{(view, index) => <div class={`tab ${active() === index() ? "active" : ""}`}><button onClick={() => { activate(index()); if (view.kind === "type") void loadType(view.signature!); updateRoute(); }}>{view.kind === "overview" ? <LayoutGrid size={15}/> : view.kind === "play" ? <Sparkles size={15}/> : view.kind === "document" ? <FileText size={15}/> : view.kind === "type" || view.kind === "model" || view.kind === "instructions" ? <ListTree size={15}/> : view.kind === "functions" || view.kind === "declarations" || view.kind === "function" || view.kind === "forms" || view.kind === "form" ? <Braces size={15}/> : <BookOpen size={15}/>}<span>{view.kind === "overview" ? t("overview") : view.kind === "play" ? view.title : view.kind === "guide" ? t("guide") : view.kind === "model" ? t("model") : view.kind === "functions" ? t("languageElements") : view.kind === "instructions" ? t("instructions") : view.kind === "declarations" ? t("declarations") : view.kind === "forms" ? t("templateForms") : view.kind === "form" ? t(`templateForm_${view.signature}`) : view.kind === "defaults" ? t("defaults") : view.kind === "type" && view.path === "input" ? t("inputType") : view.title}</span></button><Show when={index() > 0}><button class="tab-close" aria-label={`Close ${view.title}`} onClick={() => close(index())}><X size={13}/></button></Show></div>}</For></div>
        <Show when={current()?.kind === "overview"}><div class="detail case-overview">
          <h2>{caseName(selected())}</h2><p class="case-overview-intro">{caseDescription(selected())}</p>
          <div class="case-overview-meta"><div><span>{t("inputModel")}</span><code title={selected()?.inputModel}>{selected()?.inputModel}</code></div><div><span>{t("inputType")}</span><code title={selected()?.inputType}>{selected()?.inputType}</code></div><div><span>{t("projection")}</span><code>{selected()?.projectionType}{selected()?.documentPreviewAvailable ? " · DOCX → PDF" : ""}</code></div></div>
          <h3>{t("explore")}</h3><div class="case-overview-cards">
            <button onClick={openInputType}><ListTree size={21}/><strong>{t("inputType")}</strong><span>{shortType(selected()?.inputType ?? "")}</span></button>
            <button onClick={() => open({ kind: "model", title: t("model") })}><Boxes size={21}/><strong>{t("model")}</strong><span>{t("modelTypes")}: {modelTypes().length}</span></button>
            <button onClick={() => openCatalog("functions")}><Braces size={21}/><strong>{t("languageElements")}</strong><span>{functions().filter(item => item.kind === "function").length}</span></button>
            <button onClick={() => openCatalog("members")}><Boxes size={21}/><strong>{t("functions")}</strong><span>{functions().filter(item => item.kind === "member").length}</span></button>
            <button onClick={() => openCatalog("instructions")}><ListTree size={21}/><strong>{t("instructions")}</strong><span>{functions().filter(item => item.kind === "instruction").length}</span></button>
            <button onClick={() => open({ kind: "forms", title: t("templateForms") })}><Code2 size={21}/><strong>{t("templateForms")}</strong><span>{t("formExploreHint")}</span></button>
            <button onClick={() => open({ kind: "defaults", title: t("defaults") })}><Tags size={21}/><strong>{t("defaults")}</strong><span>{selected()?.defaultLocale} · {selected()?.defaultZoneId}</span></button>
          </div>
          <h3>{t("try")}</h3><div class="case-overview-cards">
            <button onClick={() => open({ kind: "play", mode: "source", title: t("htmlText") })}><Code2 size={21}/><strong>{t("htmlText")}</strong><span>{t("htmlTextHint")}</span></button>
            <button onClick={() => open({ kind: "play", mode: "visual", title: t("htmlVisual") })}><Sparkles size={21}/><strong>{t("htmlVisual")}</strong><span>{t("htmlVisualHint")}</span></button>
            <Show when={selected()?.documentPreviewAvailable}><button onClick={() => open({ kind: "document", title: t("docx") })}><FileText size={21}/><strong>{t("docx")}</strong><span>{t("docxHint")}</span></button></Show>
          </div>
        </div></Show>
        <Show when={current()?.kind === "forms" || current()?.kind === "form"}><TemplateForms dialect={syntaxDialect()} translate={t}
          selected={current()?.kind === "form" ? current()?.signature as TemplateForm : undefined}
          select={form => open({ kind: "form", title: t(`templateForm_${form}`), signature: form })}
          overview={() => open({ kind: "forms", title: t("templateForms") })}
          openFunctions={() => openCatalog("functions")} openInstructions={() => openCatalog("instructions")}/></Show>
        <Show when={current()?.kind === "document"}><div class="detail document-preview"><div class="eyebrow">{t("wordPreview")}</div><h2>{t("wordPreview")}</h2><p>{t("wordHelp")}</p><div class="document-controls"><label class="subtle icon-button upload-label"><Upload size={16}/>{docxName() || t("chooseDocx")}<input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={event => void selectDocument(event.currentTarget.files?.[0])}/></label><button class="primary icon-button" disabled={!docxBase64() || busy()} onClick={() => void evaluateDocument()}><Play size={16}/>{busy() ? t("evaluating") : t("evaluate")}</button><Show when={pdfUrl()}><a class="subtle icon-button download-link" href={pdfUrl()} download={docxName().replace(/\.docx$/i, ".pdf")}><Download size={16}/>{t("downloadPdf")}</a></Show></div><Show when={pdfUrl()} fallback={<div class="document-empty"><FileText size={32}/><span>{t("wordEmpty")}</span></div>}><iframe class="pdf-preview" title={t("wordPreview")} src={pdfUrl()}/></Show></div></Show>
        <Show when={current()?.kind === "play"}><div class="play">
          <div class="pane-head"><div><h2>{current()?.title ?? t("try")}</h2></div><div class="pane-actions">
            <StyledSelect label={t("examples")} value={current()?.signature ?? "default"} options={playExamples(current()?.mode ?? "source").map(example => ({ value: example.id, label: example.title }))} onChange={value => { const mode = current()?.mode ?? "source"; const example = playExamples(mode).find(item => item.id === value); if (example) open({ kind: "play", mode, title: example.title, signature: example.id, example }); }}/>
            <button class="subtle icon-button" aria-label={t("reset")} title={t("reset")} onClick={() => { editSource(current()?.example?.source ?? playExamples(current()?.mode ?? "source")[0]?.source ?? ""); setHtml(""); }}><RotateCcw size={16}/></button>
            <Show when={api()?.kind === "api"}><StyledSelect class="evaluation-engine" label={t("evaluationEngine")}
              title={evaluationEngine() === "browser" ? t("evaluationBrowserHint") : t("evaluationEngine")}
              value={evaluationEngine()} options={[{ value: "server", label: t("evaluationServer") }, { value: "browser", label: t("evaluationBrowser") }]}
              onChange={value => { setEvaluationEngine(value as "server" | "browser"); editSource(source()); }}/></Show>
            <button class="primary icon-button" disabled={busy() || (evaluationEngine() === "browser" && caseLoad()?.status !== "ready")} onClick={() => void evaluate()}><Play size={16} fill="currentColor"/>{busy() ? t("evaluating") : t("evaluate")}</button>
          </div></div>
          <div class="play-grid" style={`grid-template-columns:${sourcePercent()}% 10px minmax(0, 1fr)`}><section class="pane"><div class="editor-pane-head result-tabs" role="tablist" aria-label={t("source")}><button role="tab" aria-selected={sourceView() === "template"} class={sourceView() === "template" ? "active" : ""} onClick={() => setSourceView("template")}><FileCode2 size={15}/>{t("source")}</button><button role="tab" aria-selected={sourceView() === "input"} class={sourceView() === "input" ? "active" : ""} onClick={() => setSourceView("input")}><Boxes size={15}/>{t("exampleInput")}</button></div><Show when={sourceView() === "template"} fallback={<pre class="pane-code-source">{(() => { try { return JSON.stringify(JSON.parse(selected()?.exampleInput ?? "{}"), null, 2); } catch { return selected()?.exampleInput ?? ""; } })()}</pre>}><Show when={current()?.mode === "visual"} fallback={<SourceEditor value={source()} onChange={editSource} dialect={syntaxDialect()} theme={theme()} error={error()} diagnostics={diagnostics()} rootType={selected()?.inputType} modelTypes={editorTypes()} functions={functions()} resolveType={resolveEditorType} onJump={jumpToPath} onFunctionJump={jumpToFunction} onTypeJump={jumpToType}/>}><WysiwygEditor value={source()} onChange={editSource} dialect={syntaxDialect()} theme={theme()} diagnostics={diagnostics()} rootType={selected()?.inputType} modelTypes={editorTypes()} functions={functions()} resolveType={resolveEditorType} onJump={jumpToPath} onFunctionJump={jumpToFunction} onTypeJump={jumpToType} label={t}/></Show></Show></section>
            <div class="splitter play-splitter" role="separator" aria-label="Resize template and preview" aria-orientation="vertical" onPointerDown={resizePlay}/>
            <section class="pane result"><div class="result-tabs" role="tablist" aria-label={t("result")}><button role="tab" aria-selected={resultView() === "rendered"} class={resultView() === "rendered" ? "active" : ""} onClick={() => setResultView("rendered")}><Sparkles size={15}/>{t("result")}</button><button role="tab" aria-selected={resultView() === "html"} class={resultView() === "html" ? "active" : ""} onClick={() => setResultView("html")}><Code2 size={15}/>{t("generated")}</button></div><Show when={resultView() === "rendered"} fallback={<pre class="pane-code-source">{html()}</pre>}><iframe ref={element => previewFrame = element} onLoad={updatePreview} title={t("result")} sandbox="allow-same-origin" srcdoc={'<!doctype html><html><head><meta charset="utf-8"><style>html{font:15px/1.6 system-ui,sans-serif;background:#172332;color:#e9edf4}html[data-theme=light]{color-scheme:light;background:#f8f6f0;color:#273545}body{margin:24px}a{color:#8bd4df}html[data-theme=light] a{color:#116b79}table{border-collapse:collapse}td,th{border:1px solid currentColor;padding:.4em}</style></head><body></body></html>'}/></Show></section></div>
        </div></Show>
        <Show when={current()?.kind === "model"}><div class="detail"><div class="eyebrow">{t("model")}</div><h2>{selected()?.inputModel}</h2><label class="search-wrap model-search"><Search size={16}/><input class="search" placeholder={t("filter")} value={modelFilter()} onInput={event => setModelFilter(event.currentTarget.value)}/></label><div class="model-type-list"><For each={filteredModelTypes()}>{item => <button class={item.signature === selected()?.inputType ? "input-model-type" : ""} onClick={() => item.signature === selected()?.inputType ? open({ kind: "type", title: "input", signature: item.signature, path: "input", trail: [{ label: "input", signature: item.signature, path: "input" }] }) : open({ kind: "type", title: item.name, signature: item.signature })}><TypeHeading signature={item.signature}/><Show when={item.signature === selected()?.inputType}><span class="input-type-tag">{t("inputType")}</span></Show><Show when={item.description}><small title={item.description ?? ""}>{item.description}</small></Show></button>}</For></div><h3>{t("languageTypes")}</h3><div class="model-type-list"><For each={[...builtInLanguageTypes, ...languageTypeDetails().map(type => type.signature)]}>{signature => <button onClick={() => open({ kind: "type", title: shortType(signature), signature })}><TypeHeading signature={signature}/></button>}</For></div></div></Show>
        <Show when={current()?.kind === "type"}><div class="detail">
          <Show when={current().trail?.length}><div class="path-badges"><For each={current().trail}>{(crumb, index) => <><Show when={index() > 0}><ChevronRight size={14}/></Show><button class={index() === (current().trail?.length ?? 0) - 1 ? "active" : ""} onClick={() => replaceView({ kind: "type", title: crumb.label, signature: crumb.signature, path: crumb.path, trail: current().trail?.slice(0, index() + 1), property: crumb.property })}><small>{shortType(crumb.signature)}</small><strong>{crumb.label}</strong></button></>}</For></div></Show>
          <Show when={current().path}><div class="expression path-expression"><span>{t("path")}</span><code>{`\${${current().path}}`}</code><button class="icon-button" onClick={() => void navigator.clipboard.writeText(`\${${current().path}}`)}><Copy size={14}/>{t("copy")}</button></div></Show>
          <div class={current().property ? "type-layout decorated" : "type-layout"} style={current().property ? `grid-template-columns:${propertyPanelWidth()}px 10px minmax(0, 1fr)` : undefined}>
            <Show when={current().property}><section class="property-descriptor">
              <div class="descriptor-caption">{t("property")}</div><h2>{current().property?.name}</h2>
              <Show when={current().property?.declaringType}><div class="declaring-type"><span>{t("declaringType")}</span><button class="type-link" onClick={() => open({ kind: "type", title: shortType(current().property!.declaringType), signature: current().property!.declaringType })}><TypeName signature={current().property!.declaringType}/></button></div></Show>
              <Show when={current().property?.storageTypeSignature}><div class="property-storage-type"><TypeReference signature={current().property!.typeSignature}/><span>(<TypeReference signature={current().property!.storageTypeSignature}/>)</span></div></Show>
              <p>{current().property?.description}</p>
              <div class="metadata-list"><Show when={current().property?.mandatory}><span>{t("mandatory")}</span></Show><Show when={current().property?.temporalType}><span>{t("temporal")}: {current().property?.temporalType}</span></Show><Show when={current().property?.timeZoneless}><span>{t("timeZoneless")}</span></Show></div>
            </section></Show>
            <Show when={current().property}><div class="splitter property-splitter" role="separator" aria-label="Resize property details" aria-orientation="vertical" onPointerDown={resizePropertyPanel}/></Show>
            <section class="type-descriptor"><div class="descriptor-caption">{current().property ? t("propertyType") : t("type")} · {type()?.kind}</div><TypeHeading signature={current().signature ?? ""} large/>
              <p>{type()?.description}</p>
              <Show when={type()?.properties && list<ExplateProperty>(type()?.properties).length}><div class="type-properties-head"><h3>{t("properties")}</h3><label class="search-wrap property-search"><Search size={15}/><input class="search" placeholder={t("filter")} value={propertyFilter()} onInput={event => setPropertyFilter(event.currentTarget.value)}/></label></div><div class="property-table-wrap"><table class="property-table model-property-table" style={`--description-width:${propertyDescriptionWidth()}px`}><colgroup><col style={propertyNameWidth() ? `width:${propertyNameWidth()}px` : undefined}/><col style={propertyTypeWidth() ? `width:${propertyTypeWidth()}px` : undefined}/><col/><col style={`width:${propertyDescriptionWidth()}px`}/></colgroup><thead><tr><th>{t("property")}<span class="column-resizer" onPointerDown={event => resizeProperty(event, "name")}/></th><th>{t("type")}<span class="column-resizer" onPointerDown={event => resizeProperty(event, "type")}/></th><th>{t("metadata")}</th><th>{t("description")}<span class="column-resizer" onPointerDown={event => resizeProperty(event, "description")}/></th></tr></thead><tbody><For each={filteredProperties()}>{property => <tr><td><button class="property-link" onClick={() => followProperty(property)}>{property.name}</button></td><td><TypeReference signature={property.typeSignature}/><Show when={property.storageTypeSignature}><span class="storage-type"> (<TypeReference signature={property.storageTypeSignature}/>)</span></Show></td><td><div class="table-metadata"><Show when={property.mandatory}><span>{t("mandatory")}</span></Show><Show when={property.temporalType}><span>{property.temporalType}</span></Show><Show when={property.timeZoneless}><span>{t("timeZoneless")}</span></Show></div></td><td>{property.description}</td></tr>}</For></tbody></table></div></Show>
              <Show when={type()?.enumConstants && list<ExplateEnumConstant>(type()?.enumConstants).length}><h3>{t("values")}</h3><div class="property-table-wrap enum-table-wrap"><table class="property-table enum-table"><thead><tr><th>{t("constant")}</th><th>{t("description")}</th></tr></thead><tbody><For each={list<ExplateEnumConstant>(type()?.enumConstants)}>{item => <tr><td><strong>{item.name}</strong></td><td>{item.description}</td></tr>}</For></tbody></table></div></Show>
              <Show when={type()?.elementType}><p>{t("collectionHint")}</p><button class="aside-action" onClick={() => open({ kind: "type", title: shortType(type()!.elementType), signature: type()!.elementType })}><ListTree size={16}/>{t("element")} <ChevronRight class="trailing" size={15}/></button></Show>
              <Show when={type()?.keyType}><button class="aside-action" onClick={() => open({ kind: "type", title: shortType(type()!.keyType), signature: type()!.keyType })}><ListTree size={16}/>{t("keyType")} <ChevronRight class="trailing" size={15}/></button></Show>
              <Show when={type()?.valueType}><button class="aside-action" onClick={() => open({ kind: "type", title: shortType(type()!.valueType), signature: type()!.valueType })}><ListTree size={16}/>{t("valueType")} <ChevronRight class="trailing" size={15}/></button></Show>
              <Show when={list<ExplateFunction>(type()?.memberFunctions).length}><h3>{t("memberFunctions")}</h3><div class="member-function-list"><For each={list<ExplateFunction>(type()?.memberFunctions)}>{item => <button class="member-function-link" onClick={() => open({ kind: "function", title: functionTitle(item), signature: functionKey(item) })}><code>{item.name}({list<ExplateProperty>(item.arguments_).map(argument => argument.name).join(", ")})</code><span>{functionDescription(item)}</span><ChevronRight size={15}/></button>}</For></div></Show>
            </section>
          </div>
        </div></Show>
        <Show when={current()?.kind === "functions" || current()?.kind === "members" || current()?.kind === "instructions" || current()?.kind === "declarations"}><div class="detail"><div class="eyebrow">{t("available")}</div><h2>{current()?.kind === "instructions" ? t("instructions") : current()?.kind === "declarations" ? t("declarations") : current()?.kind === "members" ? t("functions") : t("languageElements")}</h2><p>{t(current()?.kind === "instructions" ? "instructionCatalogIntro" : current()?.kind === "declarations" ? "declarationCatalogIntro" : current()?.kind === "members" ? "memberCatalogIntro" : "functionCatalogIntro")}</p><label class="search-wrap"><Search size={16}/><input class="search" placeholder={t("filter")} value={filter()} onInput={event => setFilter(event.currentTarget.value)}/></label>
          <div class="filter-pills category-filters"><button class={functionCategoryFilter() === "all" ? "selected" : ""} onClick={() => setFunctionCategoryFilter("all")}>{t("all")}</button><For each={availableCategories()}>{category => <button class={functionCategoryFilter() === category ? "selected" : ""} onClick={() => setFunctionCategoryFilter(category)}>{t(category)}</button>}</For></div>
          <div class="function-list"><For each={filteredFunctions()}>{item => <button class="function-card" onClick={() => open({ kind: "function", title: functionTitle(item), signature: functionKey(item) })}><div class="function-card-head"><span class="function-card-name"><Show when={item.kind === "member"}><span class="function-owner">{shortType(item.receiverType ?? "")}<span class="function-owner-dot">.</span></span></Show><Show when={item.operatorSymbol} fallback={<strong>{item.name}</strong>}>{symbol => <strong class="operator-card-title"><code>{symbol()}</code><span>({item.name})</span></strong>}</Show></span><span class="function-card-badges"><span class="function-category">{t(functionCategory(item))}</span><Show when={functionCategoryFilter() !== "all" && functionCategoryFilter() !== functionCategory(item)}><span class="function-category">{t(functionCategoryFilter())}</span></Show></span></div><Show when={functionDescription(item) ?? functionGuide(item)}><p class="function-card-preview">{functionDescription(item) ?? functionGuide(item)}</p></Show></button>}</For></div>
        </div></Show>
        <Show when={current()?.kind === "function"}><div class="detail"><div class="eyebrow">{activeFunction()?.kind === "instruction" ? t("instructions") : activeFunction()?.kind === "declaration" ? t("declarations") : activeFunction()?.kind === "member" ? t("functions") : t("languageElements")}</div><h2>{activeFunction() ? functionTitle(activeFunction()!) : ""}</h2><Show when={functionModelType()}>{signature => <p class="function-model-link"><strong>{t("modelEntity")}:</strong> <button class="type-link" onClick={() => open({ kind: "type", title: shortType(signature()), signature: signature() })}><TypeGlyph signature={signature()}/><code>{signature()}</code></button></p>}</Show><div class="function-card-badges"><For each={activeFunction() ? functionCategories(activeFunction()!) : []}>{category => <span class="function-category">{t(category)}</span>}</For></div><Show when={activeFunction()?.kind === "member"}><p><strong>{t("type")}:</strong> <TypeReference signature={activeFunction()?.receiverType ?? "object"}/> · <strong>{t("evaluatesTo")}:</strong> <TypeReference signature={activeFunction()?.resultType ?? "object"}/></p><pre class="function-example">{activeFunction()?.exampleSyntax}</pre></Show><Show when={activeFunction() && functionDescription(activeFunction()!)}><div class="function-explanation"><strong>{t("packaged")}</strong><p>{functionDescription(activeFunction()!)}</p></div></Show><Show when={activeFunction() && functionGuide(activeFunction()!)}><p>{functionGuide(activeFunction()!)}</p></Show><Show when={activeFunction()?.kind !== "member" && activeFunction()}>{item => <SyntaxDiagram item={item()} translate={t} onNavigate={target => { if (target === "functions" || target === "instructions") openCatalog(target); }}/>}</Show><Show when={activeFunction()?.exampleTemplate}><h3>{t("example")}</h3><HighlightedCode class="function-example" source={activeFunction()?.exampleTemplate ?? ""}/><button class="subtle icon-button" onClick={() => { const item = activeFunction(); if (item) open({ kind: "play", title: functionTitle(item), signature: `function:${functionKey(item)}`, example: { id: `function:${functionKey(item)}`, title: functionTitle(item), source: item.exampleTemplate ?? "", dialect: selected()?.syntaxDialect === "modern" ? "modern" : "classic" } }); }}><Play size={15}/>{t("try")}</button></Show><Show when={activeArguments().length}><h3>{activeFunction()?.kind === "member" ? t("arguments") : t("properties")}</h3><div class="property-table-wrap"><table class="property-table"><thead><tr><th class="argument-position">#</th><th>{t("property")}</th><th>{t("type")}</th><th>{t("description")}</th></tr></thead><tbody><For each={activeArguments()}>{argument => <tr><td class="argument-position">{positionalIndex(argument.name) >= 0 ? positionalIndex(argument.name) + 1 : ""}</td><td><strong>{argument.name}</strong></td><td><TypeReference signature={argument.typeSignature}/></td><td>{argument.description}</td></tr>}</For></tbody></table></div></Show><Show when={activeFunction()?.kind !== "member"}><p class="result-type-note"><strong>{t("evaluatesTo")}:</strong> {activeFunction()?.resultType ? <TypeReference signature={activeFunction()!.resultType}/> : t(activeFunction()?.kind === "instruction" ? "templateEffect" : "contextualValue")}</p></Show></div></Show>
        <Show when={current()?.kind === "defaults"}><div class="detail guide"><h2>{t("defaults")}</h2><dl class="default-values"><dt>{t("locale")}</dt><dd>{selected()?.defaultLocale}</dd><dt>{t("zone")}</dt><dd>{selected()?.defaultZoneId}</dd><dt>Date</dt><dd><code>{selected()?.defaultTemporalDatePattern || t("standardNumber")}</code></dd><dt>Time</dt><dd><code>{selected()?.defaultTemporalTimePattern || t("standardNumber")}</code></dd><dt>DateTime</dt><dd><code>{selected()?.defaultTemporalDateTimePattern || t("standardNumber")}</code></dd><dt>{t("datePattern")} · date</dt><dd><code>{selected()?.defaultDatePattern}</code></dd><dt>{t("numberPattern")}</dt><dd><code>{selected()?.defaultNumberPattern || t("standardNumber")}</code></dd></dl></div></Show>
        <Show when={current()?.kind === "guide"}><div class="detail guide"><div class="eyebrow">PlateScript · {t("guide")}</div><h2>{t("guideTitle")}</h2><p>{t("guideIntro")}</p>
          <nav class="guide-toc"><a href="#guide-overview">{t("guideOverview")}</a><a href="#guide-model">{t("guideModel")}</a><a href="#guide-escapes">{t("templateForms")}</a><a href="#guide-expressions">{t("guideExpressions")}</a><a href="#guide-functions">{t("languageElements")}</a><a href="#guide-instructions">{t("guideInstructions")}</a><a href="#guide-flow">{t("guideFlow")}</a><a href="#guide-collections">{t("guideCollections")}</a><a href="#guide-formats">{t("guideFormats")}</a><Show when={selected()?.documentPreviewAvailable}><a href="#guide-word">{t("wordPreview")}</a></Show><a href="#guide-errors">{t("guideErrors")}</a></nav>
          <section id="guide-overview"><h3>{t("guideOverview")}</h3><p>{t("guideOverviewText")}</p><div class="guide-steps"><span>{t("inputType")}</span><ChevronRight size={16}/><span>Parse</span><ChevronRight size={16}/><span>{t("evaluate")}</span><ChevronRight size={16}/><span>{t("result")}</span></div></section>
          <section id="guide-model"><h3>{t("guideModel")}</h3><p>{t("guideModelText")}</p><div class="guide-meta"><strong>{t("inputModel")}</strong><code>{selected()?.inputModel}</code><strong>{t("instructionModel")}</strong><code>{selected()?.instructionModel}</code><strong>{t("inputType")}</strong><code>{selected()?.inputType}</code></div><p>{t("guideModelDetail")}</p></section>
          <section id="guide-escapes"><h3>{t("templateForms")}</h3><p>{t("templateFormsIntro")}</p><p>{t("templateFormsBoundary")}</p><button class="subtle icon-button" onClick={() => open({ kind: "forms", title: t("templateForms") })}><Braces size={15}/>{t("templateForms")}</button></section>
          <section id="guide-expressions"><h3>{t("guideExpressions")}</h3><p>{t(syntaxDialect() === "modern" ? "modernGuideExpressions" : "guideExpressionText")}</p><HighlightedCode source={syntaxDialect() === "modern" ? "${input.customer.firstName}\n${greeting(input.customer.firstName)}\n${\"Items: \" + 3}\n${const label = \"Ready\"; label + \"!\"}" : "${input.customer.firstName}\n${(greeting input.customer.firstName)}"}/><p>{t("guideExpressionDetail")}</p><h4>{t("guideScope")}</h4><p>{t("guideScopeText")}</p></section>
          <section id="guide-functions"><h3>{t("languageElements")}</h3><p>{t("functionCatalogIntro")}</p><p>{t("operatorGuide")}</p><HighlightedCode source={syntaxDialect() === "modern" ? "2 + 3 * 4\n!input.active\ninput.total > 20 ? \"High\" : \"Standard\"\nforeach (const line of input.lines) { emit(line.product); }" : "(add 2 (multiply 3 4))\n(not input.active)"}/><button class="subtle icon-button" onClick={() => openCatalog("functions")}><Braces size={15}/>{t("languageElements")}</button></section>
          <section id="guide-instructions"><h3>{t("guideInstructions")}</h3><p>{t(syntaxDialect() === "modern" ? "modernGuideInstructions" : "guideInstructionText")}</p><HighlightedCode source={syntaxDialect() === "modern" ? "%(foreach (const line of input.lines))\n  <li>${line.product}</li>\n%(end)" : "%(for-each input.lines line)\n  <li>${line.product}</li>\n%(end)"}/><p>{t("instructionCatalogIntro")}</p><button class="subtle icon-button" onClick={() => openCatalog("instructions")}><ListTree size={15}/>{t("instructions")}</button><button class="subtle icon-button" onClick={() => open({ kind: "forms", title: t("templateForms") })}><Braces size={15}/>{t("templateForms")}</button></section>
          <section id="guide-flow"><h3>{t("guideFlow")}</h3><p>{t(syntaxDialect() === "modern" ? "modernGuideFlow" : "guideFlowText")}</p><HighlightedCode source={syntaxDialect() === "modern" ? "%{\n  foreach (const word of list<string>[\"Ada\", \"Grace\"]) {\n    emit(word + \" \");\n  }\n}\n\n%(foreach (const line of input.lines))\n  <li>${line.product}</li>\n%(end)" : "%(if input.active)\n  <p>${input.name}</p>\n%(else)\n  <p>Inactive</p>\n%(end)\n\n%(for-each-entry input.itemsById key: id value: item)\n  ${id}: ${item.name}\n%(empty)\n  no items\n%(end)"}/></section>
          <section id="guide-collections"><h3>{t("guideCollections")}</h3><p>{t("guideCollectionsText")}</p><p>{t("guideCollectionDetail")}</p><Show when={syntaxDialect() === "modern"}><p>{t("modernGuideLiterals")}</p><HighlightedCode source={"${const labels: list<string> = [\"draft\", \"ready\"]; labels[1]}\n${const prices: map<string, integer> = { \"book\": 12 }; prices[\"book\"]}\n${const person: Person = { name: \"Ada\", address: { city: \"Berlin\" } }; person.name}\n${Person { name: \"Ada\" }}"}/></Show><h4>{t("guideWhitespace")}</h4><p>{t("guideWhitespaceText")}</p></section>
          <section id="guide-formats"><h3>{t("guideFormats")}</h3><p>{t("guideFormatsText")}</p><p>{t("guideFormatDetail")}</p><p>{t("guideSafetyText")}</p><button class="subtle icon-button" onClick={() => open({ kind: "defaults", title: t("defaults") })}><Tags size={15}/>{t("defaults")}</button></section>
          <Show when={selected()?.documentPreviewAvailable}><section id="guide-word"><h3>{t("wordPreview")}</h3><p>{t("guideWordDetail")}</p><HighlightedCode source={"${input.salutation} ${input.lastName}"}/><p>{t("guideWordLayout")}</p><p>{t("guideWordDeep")}</p><button class="subtle icon-button" onClick={() => open({ kind: "document", title: t("wordPreview") })}><FileText size={15}/>{t("wordPreview")}</button></section></Show>
          <section id="guide-errors"><h3>{t("guideErrors")}</h3><p>{t("guideErrorsText")}</p><HighlightedCode source={syntaxDialect() === "modern" ? "${formatNumber(input.total, \"#,##0.00\")}" : "${(format-number input.total \"#,##0.00\")}"}/><p>{t("guideErrorDetail")}</p><h4>{t("guideValidate")}</h4><p>{t("guideValidateText")}</p></section>
        </div></Show>
      </section>
    </section>
    </Show>
  </main>;
}
