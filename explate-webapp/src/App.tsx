import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { BookOpen, Boxes, Braces, CalendarDays, ChevronRight, CircleDot, Code2, Copy, FileCode2, Hash, ListTree, Moon, Play, RotateCcw, Search, Sparkles, Sun, Tags, Type as TypeIcon, X } from "lucide-solid";
import type { ExplateEnumConstant, ExplateFunction, ExplateLocalizedText, ExplateProperty, ExplateType, ExplateUseCase } from "@dev.hiconic/explate_explate-api-model";
import { connect, ExplateRequestError, type ExplateApi, type ExplateDiagnostic } from "./api";
import { SourceEditor } from "./SourceEditor";
import { detectLanguage, languages, translate, type Language } from "./i18n";

type Crumb = { label: string; signature: string; path?: string };
type View = { kind: "play" | "type" | "model" | "functions" | "function" | "guide"; title: string; signature?: string; path?: string; trail?: Crumb[]; propertyDescription?: string };
const list = <T,>(value: Iterable<T> | null | undefined): T[] => value ? Array.from(value) : [];
const shortType = (signature: string) => signature.replace(/(?:[\w$]+\.)+([\w$]+)/g, "$1")
  .replace(/\blist</gi, "List<").replace(/\bset</gi, "Set<").replace(/\bmap</gi, "Map<");
const targetType = (signature: string) => signature.match(/<([^,>]+)/)?.[1] ?? signature;
const timeout = <T,>(promise: Promise<T>, ms: number, message: string): Promise<T> => new Promise((resolve, reject) => {
  const timer = window.setTimeout(() => reject(new Error(message)), ms);
  promise.then(value => { clearTimeout(timer); resolve(value); }, reason => { clearTimeout(timer); reject(reason); });
});

export function App() {
  const [api, setApi] = createSignal<ExplateApi>();
  const [cases, setCases] = createSignal<ExplateUseCase[]>([]);
  const [selected, setSelected] = createSignal<ExplateUseCase>();
  const [views, setViews] = createSignal<View[]>([{ kind: "guide", title: "Guide" }]);
  const [active, setActive] = createSignal(0);
  const [source, setSource] = createSignal("");
  const [html, setHtml] = createSignal("");
  const [type, setType] = createSignal<ExplateType>();
  const [functions, setFunctions] = createSignal<ExplateFunction[]>([]);
  const [filter, setFilter] = createSignal("");
  const [error, setError] = createSignal("");
  const [diagnostics, setDiagnostics] = createSignal<ExplateDiagnostic[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [phase, setPhase] = createSignal("Connecting to demo…");
  const [sidebarWidth, setSidebarWidth] = createSignal(260);
  const [sourcePercent, setSourcePercent] = createSignal(50);
  const [propertyNameWidth, setPropertyNameWidth] = createSignal(300);
  const [propertyTypeWidth, setPropertyTypeWidth] = createSignal(230);
  const [language, setLanguage] = createSignal<Language>(detectLanguage());
  const [theme, setTheme] = createSignal<"dark" | "light">(localStorage.getItem("explate.theme") === "light" ? "light" : "dark");
  const [functionKind, setFunctionKind] = createSignal<"all" | "function" | "instruction">("all");
  const [modelTypes, setModelTypes] = createSignal<ExplateType[]>([]);
  const t = (key: string) => translate(language(), key);
  const translation = (useCase?: ExplateUseCase) => list<ExplateLocalizedText>(useCase?.translations)
    .find(item => item.language === language());
  const caseName = (useCase?: ExplateUseCase) => translation(useCase)?.name ?? useCase?.name ?? "";
  const caseDescription = (useCase?: ExplateUseCase) => translation(useCase)?.description ?? useCase?.description ?? "";
  function typeCategory(signature: string) {
    if (/^(list|set|map)</i.test(signature) && signature.includes("<")) return "collection";
    const reflected = modelTypes().find(item => item.signature === signature);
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
      category() === "enum" ? <Tags size={13}/> : category() === "number" ? <Hash size={13}/> :
      category() === "date" ? <CalendarDays size={13}/> : category() === "boolean" ? <CircleDot size={13}/> :
      category() === "text" ? <TypeIcon size={13}/> : <Code2 size={13}/>
    }</span>;
  }
  const current = createMemo(() => views()[active()]);
  const activeFunction = createMemo(() => current()?.kind === "function" ? functions().find(item => item.typeSignature === current().signature) : undefined);

  onMount(() => void initialize());
  onMount(() => { document.documentElement.dataset.theme = theme(); document.documentElement.lang = language(); });
  function changeTheme(value: "dark" | "light") { setTheme(value); localStorage.setItem("explate.theme", value); document.documentElement.dataset.theme = value; }
  function changeLanguage(value: Language) { setLanguage(value); localStorage.setItem("explate.language", value); document.documentElement.lang = value; }

  async function initialize() {
    try {
      setPhase("Connecting to demo…");
      const client = await connect(); setApi(client);
      setPhase("Loading use cases…");
      const catalog = await client.catalog();
      setPhase("Preparing example…");
      const available = list(catalog.useCases);
      setCases(available);
      if (available.length) await choose(available[0]);
    } catch (caught) { fail(caught); }
  }

  async function choose(useCase: ExplateUseCase) {
    setSelected(useCase); setSource(useCase.exampleTemplate ?? ""); setHtml(""); setType(undefined); setFunctions([]); setModelTypes([]);
    setViews([{ kind: "play", title: useCase.name }, { kind: "guide", title: "Guide" }]); setActive(0); setError(""); setDiagnostics([]);
    await loadFunctions(useCase);
    void loadModelTypes(useCase);
    await evaluate();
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
        if (item.kind === "entity" || item.kind === "enum") found.push(item);
        for (const property of list<ExplateProperty>(item.properties)) {
          const next = targetType(property.typeSignature);
          if (!seen.has(next) && next.includes(".")) queue.push(next);
        }
      } catch { /* A referenced type can belong to a dependency outside the selected input model. */ }
    }
    if (selected()?.useCaseId === useCase.useCaseId) setModelTypes(found.sort((a, b) => a.name.localeCompare(b.name)));
  }

  async function loadFunctions(useCase = selected()) {
    if (!useCase || !api()) return;
    try { setFunctions(list((await api()!.functions(useCase.useCaseId)).functions)); }
    catch (caught) { fail(caught); }
  }

  function open(view: View) {
    if (view.kind === "type" && current()?.kind === "type") {
      setViews(items => items.map((item, index) => index === active() ? view : item));
      void loadType(view.signature!);
      return;
    }
    const existing = views().findIndex(item => item.kind === view.kind && item.signature === view.signature && item.path === view.path);
    if (existing >= 0) setActive(existing);
    else { setViews(items => [...items, view]); setActive(views().length - 1); }
    if (view.kind === "type") void loadType(view.signature!);
  }

  async function loadType(signature: string) {
    if (!api() || !selected()) return;
    setType(undefined);
    try { setType(await api()!.type(selected()!.useCaseId, signature)); }
    catch (caught) { fail(caught); }
  }

  function followProperty(name: string, signature: string, description?: string) {
    const path = current().kind === "type" && current().path ? `${current().path}.${name}` : undefined;
    const trail = [...(current().trail ?? []), { label: name, signature, path }];
    open({ kind: "type", title: name, signature, path, trail, propertyDescription: description });
  }

  function jumpToPath(path: string) {
    const parts = path.split(".");
    if (parts[0] !== "input" || !selected()) return;
    let signature = selected()!.inputType;
    const trail: Crumb[] = [{ label: "input", signature, path: "input" }];
    let propertyDescription: string | undefined;
    for (let index = 1; index < parts.length; index++) {
      const owner = modelTypes().find(item => item.signature === signature);
      const property = list<ExplateProperty>(owner?.properties).find(item => item.name === parts[index]);
      if (!property) return;
      signature = property.typeSignature;
      propertyDescription = property.description;
      trail.push({ label: parts[index], signature, path: parts.slice(0, index + 1).join(".") });
    }
    open({ kind: "type", title: parts.at(-1)!, signature, path, trail, propertyDescription });
  }

  function close(index: number) {
    if (index === 0) return;
    setViews(items => items.filter((_, position) => position !== index));
    if (active() >= index) setActive(Math.max(0, active() - 1));
  }

  async function evaluate() {
    if (!api() || !selected()) return;
    setBusy(true); setError(""); setDiagnostics([]);
    try { setHtml((await timeout(api()!.html(selected()!.useCaseId, source()), 20000, t("timeout"))).generatedHtml); }
    catch (caught) { fail(caught); }
    finally { setBusy(false); }
  }

  function fail(caught: unknown) {
    setError(caught instanceof Error ? caught.message : String(caught));
    setDiagnostics(caught instanceof ExplateRequestError ? caught.diagnostics : []);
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
  function resizeProperty(event: PointerEvent, column: "name" | "type") {
    const initial = column === "name" ? propertyNameWidth() : propertyTypeWidth();
    drag(event, distance => {
      const width = Math.min(650, Math.max(120, initial + distance));
      if (column === "name") setPropertyNameWidth(width);
      else setPropertyTypeWidth(width);
    });
  }
  const visibleFunctions = createMemo(() => functions().filter(item =>
    (functionKind() === "all" || item.kind === functionKind()) &&
    `${item.name} ${item.kind} ${item.description ?? ""}`.toLowerCase().includes(filter().toLowerCase())));

  return <main>
    <header><div class="brand"><span class="brand-mark"><Braces size={22} strokeWidth={2.2}/></span><div><strong>Explate</strong><small>Modeled template guide</small></div></div>
      <nav><For each={cases()}>{useCase => <button class={selected()?.useCaseId === useCase.useCaseId ? "chosen" : ""} onClick={() => void choose(useCase)}><Sparkles size={15}/>{caseName(useCase)}</button>}</For></nav>
      <label class="header-select"><span class="sr-only">Language</span><select aria-label="Language" value={language()} onChange={event => changeLanguage(event.currentTarget.value as Language)}><For each={Object.entries(languages)}>{([code, name]) => <option value={code}>{name}</option>}</For></select></label>
      <button class="subtle icon-button theme-toggle" aria-label={t("theme")} title={theme() === "dark" ? t("light") : t("dark")} onClick={() => changeTheme(theme() === "dark" ? "light" : "dark")}>{theme() === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</button>
      <button class="subtle icon-button" onClick={() => open({ kind: "guide", title: t("guide") })}><BookOpen size={16}/>{t("guide")}</button>
    </header>
    <Show when={error()}><div class="error"><strong>{t("error")}</strong><span>{error()}</span><button aria-label="Dismiss error" onClick={() => setError("")}><X size={17}/></button></div></Show>
    <section class="workspace">
      <aside style={`width:${sidebarWidth()}px`}><div class="eyebrow">{t("explore")}</div><h2>{selected() ? caseName(selected()) : phase()}</h2><p>{caseDescription(selected())}</p>
        <div class="case-meta"><span>{t("inputModel")}</span><code title={selected()?.inputModel}>{selected()?.inputModel}</code><span>{t("inputType")}</span><code title={selected()?.inputType}>{shortType(selected()?.inputType ?? "")}</code><span>{t("projection")}</span><code>{selected()?.projectionType}</code></div>
        <button class="aside-action" onClick={() => { const signature = selected()?.inputType; if (signature) open({ kind: "type", title: "input", signature, path: "input", trail: [{ label: "input", signature, path: "input" }] }); }} disabled={!selected()}><ListTree size={17}/>{t("input")} <ChevronRight class="trailing" size={16}/></button>
        <button class="aside-action" onClick={() => open({ kind: "model", title: t("model") })} disabled={!selected()}><ListTree size={17}/>{t("model")} <span class="count trailing">{modelTypes().length}</span></button>
        <button class="aside-action" onClick={() => open({ kind: "functions", title: t("functions") })} disabled={!selected()}><Braces size={17}/>{t("functions")} <span class="count trailing">{functions().length}</span></button>
      </aside>
      <div class="splitter sidebar-splitter" role="separator" aria-label="Resize navigation" aria-orientation="vertical" onPointerDown={resizeSidebar}/>
      <section class="content">
        <div class="tabs"><For each={views()}>{(view, index) => <div class={`tab ${active() === index() ? "active" : ""}`}><button onClick={() => { setActive(index()); if (view.kind === "type") void loadType(view.signature!); }}>{view.kind === "play" ? <Sparkles size={15}/> : view.kind === "type" || view.kind === "model" ? <ListTree size={15}/> : view.kind === "functions" || view.kind === "function" ? <Braces size={15}/> : <BookOpen size={15}/>}<span>{view.kind === "play" ? caseName(selected()) : view.kind === "guide" ? t("guide") : view.kind === "model" ? t("model") : view.kind === "functions" ? t("functions") : view.title}</span></button><Show when={index() > 0}><button class="tab-close" aria-label={`Close ${view.title}`} onClick={() => close(index())}><X size={13}/></button></Show></div>}</For></div>
        <Show when={current()?.kind === "play"}><div class="play">
          <div class="pane-head"><div><div class="eyebrow">{t("playground")}</div><h2>{t("try")}</h2></div><div class="pane-actions"><button class="subtle icon-button" title={t("reset")} onClick={() => { setSource(selected()?.exampleTemplate ?? ""); setError(""); }}><RotateCcw size={16}/>{t("reset")}</button><button class="primary icon-button" disabled={busy()} onClick={() => void evaluate()}><Play size={16} fill="currentColor"/>{busy() ? t("evaluating") : t("evaluate")}</button></div></div>
          <div class="play-grid" style={`grid-template-columns:${sourcePercent()}% 10px minmax(0, 1fr)`}><section class="pane"><h3><FileCode2 size={15}/>{t("source")}</h3><SourceEditor value={source()} onChange={value => { setSource(value); setError(""); setDiagnostics([]); }} theme={theme()} error={error()} diagnostics={diagnostics()} rootType={selected()?.inputType} modelTypes={modelTypes()} functions={functions()} onJump={jumpToPath}/></section>
            <div class="splitter play-splitter" role="separator" aria-label="Resize template and preview" aria-orientation="vertical" onPointerDown={resizePlay}/>
            <section class="pane result"><h3><Sparkles size={15}/>{t("result")}</h3><iframe title={t("result")} sandbox="" srcdoc={`<!doctype html><html><head><meta charset="utf-8"><style>html{color-scheme:${theme()};font:15px/1.6 system-ui,sans-serif;background:${theme() === "dark" ? "#172332" : "#f8f6f0"};color:${theme() === "dark" ? "#e9edf4" : "#273545"}}body{margin:24px}a{color:${theme() === "dark" ? "#8bd4df" : "#116b79"}}table{border-collapse:collapse}td,th{border:1px solid currentColor;padding:.4em}</style></head><body>${html()}</body></html>`}/></section></div>
          <details class="html-source"><summary><Code2 size={15}/>{t("generated")}</summary><pre>{html()}</pre></details>
        </div></Show>
        <Show when={current()?.kind === "model"}><div class="detail"><div class="eyebrow">{t("inputModel")}</div><h2>{selected()?.inputModel}</h2><p>{t("noPath")}</p><div class="model-type-list"><For each={modelTypes()}>{item => <button onClick={() => open({ kind: "type", title: item.name, signature: item.signature })}><strong>{item.name}</strong><span>{item.kind}</span><small>{item.description}</small></button>}</For></div></div></Show>
        <Show when={current()?.kind === "type"}><div class="detail"><div class="breadcrumbs"><For each={current().trail ?? []}>{(crumb, index) => <><Show when={index() > 0}><ChevronRight size={13}/></Show><button onClick={() => open({ kind: "type", title: crumb.label, signature: targetType(crumb.signature), path: crumb.path, trail: current().trail?.slice(0, index() + 1) })}>{crumb.label}</button></>}</For></div><div class="eyebrow">{type()?.kind ?? t("type")} · {type()?.signature}</div><h2>{shortType(type()?.signature ?? "") || "Loading…"}</h2>
          <Show when={current().path && !current().signature?.includes("<")}><div class="expression"><span>{t("path")}</span><code>{`\${${current().path}}`}</code><button class="icon-button" onClick={() => void navigator.clipboard.writeText(`\${${current().path}}`)}><Copy size={14}/>{t("copy")}</button></div></Show>
          <Show when={!current().path}><p>{t("noPath")}</p></Show>
          <Show when={current().propertyDescription}><p class="property-context"><strong>{current().path}</strong>{current().propertyDescription}</p></Show>
          <p>{type()?.description}</p>
          <Show when={type()?.properties && list<ExplateProperty>(type()?.properties).length}><h3>{t("properties")}</h3><div class="property-table-wrap"><table class="property-table"><colgroup><col style={`width:${propertyNameWidth()}px`}/><col style={`width:${propertyTypeWidth()}px`}/><col/></colgroup><thead><tr><th>{t("property")}<span class="column-resizer" onPointerDown={event => resizeProperty(event, "name")}/></th><th>{t("type")}<span class="column-resizer" onPointerDown={event => resizeProperty(event, "type")}/></th><th>{t("description")}</th></tr></thead><tbody><For each={list<ExplateProperty>(type()?.properties)}>{property => <tr><td><button class="property-link" onClick={() => followProperty(property.name, property.typeSignature, property.description)}>{property.name}</button></td><td><button class="type-link" title={property.typeSignature} onClick={() => open({ kind: "type", title: shortType(targetType(property.typeSignature)), signature: targetType(property.typeSignature) })}><TypeGlyph signature={property.typeSignature}/><span>{shortType(property.typeSignature)}</span></button></td><td>{property.description}</td></tr>}</For></tbody></table></div></Show>
          <Show when={type()?.enumConstants && list<ExplateEnumConstant>(type()?.enumConstants).length}><h3>{t("values")}</h3><div class="property-list"><For each={list<ExplateEnumConstant>(type()?.enumConstants)}>{item => <div class="enum"><strong>{item.name}</strong><small>{item.description}</small></div>}</For></div></Show>
          <Show when={type()?.elementType}><p>{t("collectionHint")}</p><button class="aside-action" onClick={() => open({ kind: "type", title: shortType(type()!.elementType), signature: type()!.elementType, trail: current().trail })}><ListTree size={16}/>{t("element")} <ChevronRight class="trailing" size={15}/></button></Show>
        </div></Show>
        <Show when={current()?.kind === "functions"}><div class="detail"><div class="eyebrow">{t("available")}</div><h2>{t("functions")} &amp; {t("instructions")}</h2><div class="filter-pills"><button class={functionKind() === "all" ? "selected" : ""} onClick={() => setFunctionKind("all")}>{t("all")}</button><button class={functionKind() === "function" ? "selected" : ""} onClick={() => setFunctionKind("function")}>{t("functions")}</button><button class={functionKind() === "instruction" ? "selected" : ""} onClick={() => setFunctionKind("instruction")}>{t("instructions")}</button></div><label class="search-wrap"><Search size={16}/><input class="search" placeholder={t("filter")} value={filter()} onInput={event => setFilter(event.currentTarget.value)}/></label>
          <div class="function-list"><For each={visibleFunctions()}>{item => <button class="function-card" onClick={() => open({ kind: "function", title: item.name, signature: item.typeSignature })}><div><span class="tag">{item.kind === "function" ? t("functions") : t("instructions")}</span><strong>{item.name}</strong></div><p>{item.description ?? item.guide}</p><code>{item.exampleSyntax}</code><Show when={list<ExplateProperty>(item.arguments_).length}><small>{t("arguments")}: {list<ExplateProperty>(item.arguments_).map(arg => arg.name).join(", ")}</small></Show></button>}</For></div>
        </div></Show>
        <Show when={current()?.kind === "function"}><div class="detail"><div class="eyebrow">{activeFunction()?.kind === "instruction" ? t("instructions") : t("functions")} · {activeFunction()?.typeSignature}</div><h2>{activeFunction()?.name}</h2><Show when={activeFunction()?.description}><div class="function-explanation"><strong>{t("packaged")}</strong><p>{activeFunction()?.description}</p></div></Show><Show when={activeFunction()?.guide}><p>{activeFunction()?.guide}</p></Show><div class="expression"><span>{t("syntax")}</span><code>{activeFunction()?.exampleSyntax}</code><button class="icon-button" onClick={() => void navigator.clipboard.writeText(activeFunction()?.exampleSyntax ?? "")}><Copy size={14}/>{t("copy")}</button></div><Show when={activeFunction()?.exampleTemplate}><h3>{t("example")}</h3><pre class="function-example">{activeFunction()?.exampleTemplate}</pre><button class="subtle icon-button" onClick={() => { setSource(activeFunction()?.exampleTemplate ?? ""); setActive(0); }}><Play size={15}/>{t("try")}</button></Show><Show when={list<ExplateProperty>(activeFunction()?.arguments_).length}><h3>{t("arguments")}</h3><div class="property-table-wrap"><table class="property-table"><thead><tr><th>{t("property")}</th><th>{t("type")}</th><th>{t("description")}</th></tr></thead><tbody><For each={list<ExplateProperty>(activeFunction()?.arguments_)}>{argument => <tr><td><strong>{argument.name}</strong></td><td><span class="type-link"><TypeGlyph signature={argument.typeSignature}/><code>{shortType(argument.typeSignature)}</code></span></td><td>{argument.description}</td></tr>}</For></tbody></table></div></Show></div></Show>
        <Show when={current()?.kind === "guide"}><div class="detail guide"><div class="eyebrow">{t("guide")}</div><h2>{t("guideTitle")}</h2><p>{t("guideIntro")}</p><div class="guide-meta"><strong>{t("inputModel")}</strong><code>{selected()?.inputModel}</code><strong>{t("instructionModel")}</strong><code>{selected()?.instructionModel}</code><strong>{t("inputType")}</strong><code>{selected()?.inputType}</code></div><h3>{t("guideModel")}</h3><p>{t("guideModelText")}</p><h3>{t("guideExpressions")}</h3><p>{t("guideExpressionText")}</p><pre>{"${input.customer.firstName}\n${(greeting input.customer.firstName)}"}</pre><h3>{t("guideCollections")}</h3><p>{t("guideCollectionsText")}</p><h3>{t("guideInstructions")}</h3><p>{t("guideInstructionText")}</p><pre>{"%(for-each input.lines line)\n  <li>${line.product}</li>\n%(end)"}</pre><h3>{t("guideWhitespace")}</h3><p>{t("guideWhitespaceText")}</p><h3>{t("guideFunctions")}</h3><p>{t("guideFunctionText")}</p><h3>{t("guideFormats")}</h3><p>{t("guideFormatsText")}</p><h3>{t("guideErrors")}</h3><p>{t("guideErrorsText")}</p><pre>{"${(format-number input.total \"#,##0.00\")}"}</pre></div></Show>
      </section>
    </section>
  </main>;
}
