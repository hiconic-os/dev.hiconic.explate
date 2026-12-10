import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { BookOpen, Braces, ChevronRight, Code2, Copy, FileCode2, ListTree, Play, Search, Sparkles, X } from "lucide-solid";
import type { ExplateEnumConstant, ExplateFunction, ExplateProperty, ExplateType, ExplateUseCase } from "@dev.hiconic/explate_explate-api-model";
import { connect, type ExplateApi } from "./api";
import { SourceEditor } from "./SourceEditor";

type Crumb = { label: string; signature: string; path: string };
type View = { kind: "play" | "type" | "functions" | "function" | "guide"; title: string; signature?: string; path?: string; trail?: Crumb[]; propertyDescription?: string };
const list = <T,>(value: Iterable<T> | null | undefined): T[] => value ? Array.from(value) : [];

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
  const [busy, setBusy] = createSignal(false);
  const [phase, setPhase] = createSignal("Connecting to demo…");
  const [sidebarWidth, setSidebarWidth] = createSignal(260);
  const [sourcePercent, setSourcePercent] = createSignal(50);
  const [propertyNameWidth, setPropertyNameWidth] = createSignal(300);
  const [propertyTypeWidth, setPropertyTypeWidth] = createSignal(230);
  const current = createMemo(() => views()[active()]);
  const activeFunction = createMemo(() => current()?.kind === "function" ? functions().find(item => item.typeSignature === current().signature) : undefined);

  onMount(() => void initialize());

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
    setSelected(useCase); setSource(useCase.exampleTemplate ?? ""); setHtml(""); setType(undefined); setFunctions([]);
    setViews([{ kind: "play", title: useCase.name }, { kind: "guide", title: "Guide" }]); setActive(0); setError("");
    await loadFunctions(useCase);
    await evaluate();
  }

  async function loadFunctions(useCase = selected()) {
    if (!useCase || !api()) return;
    try { setFunctions(list((await api()!.functions(useCase.useCaseId)).functions)); }
    catch (caught) { fail(caught); }
  }

  function open(view: View) {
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
    const path = current().kind === "type" && current().path ? `${current().path}.${name}` : `input.${name}`;
    const trail = [...(current().trail ?? []), { label: name, signature, path }];
    open({ kind: "type", title: name, signature, path, trail, propertyDescription: description });
  }

  function close(index: number) {
    if (index === 0) return;
    setViews(items => items.filter((_, position) => position !== index));
    if (active() >= index) setActive(Math.max(0, active() - 1));
  }

  async function evaluate() {
    if (!api() || !selected()) return;
    setBusy(true); setError("");
    try { setHtml((await api()!.html(selected()!.useCaseId, source())).generatedHtml); }
    catch (caught) { fail(caught); }
    finally { setBusy(false); }
  }

  function fail(caught: unknown) { setError(caught instanceof Error ? caught.message : String(caught)); }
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
    `${item.name} ${item.kind} ${item.description ?? ""}`.toLowerCase().includes(filter().toLowerCase())));

  return <main>
    <header><div class="brand"><span class="brand-mark"><Braces size={22} strokeWidth={2.2}/></span><div><strong>Explate</strong><small>Modeled template guide</small></div></div>
      <nav><For each={cases()}>{useCase => <button class={selected()?.useCaseId === useCase.useCaseId ? "chosen" : ""} onClick={() => void choose(useCase)}><Sparkles size={15}/>{useCase.name}</button>}</For></nav>
      <button class="subtle icon-button" onClick={() => open({ kind: "guide", title: "Guide" })}><BookOpen size={16}/>Guide</button>
    </header>
    <Show when={error()}><div class="error"><strong>Request failed</strong><span>{error()}</span><button aria-label="Dismiss error" onClick={() => setError("")}><X size={17}/></button></div></Show>
    <section class="workspace">
      <aside style={`width:${sidebarWidth()}px`}><div class="eyebrow">Explore</div><h2>{selected()?.name ?? phase()}</h2><p>{selected()?.description}</p>
        <button class="aside-action" onClick={() => { const signature = selected()?.inputType; if (signature) open({ kind: "type", title: "Input", signature, path: "input", trail: [{ label: "input", signature, path: "input" }] }); }} disabled={!selected()}><ListTree size={17}/>Input model <ChevronRight class="trailing" size={16}/></button>
        <button class="aside-action" onClick={() => open({ kind: "functions", title: "Functions" })} disabled={!selected()}><Braces size={17}/>Functions <span class="count trailing">{functions().length}</span></button>
        <div class="aside-note">Navigate from a property to keep its expression path. Click a type name to inspect its structure.</div>
      </aside>
      <div class="splitter sidebar-splitter" role="separator" aria-label="Resize navigation" aria-orientation="vertical" onPointerDown={resizeSidebar}/>
      <section class="content">
        <div class="tabs"><For each={views()}>{(view, index) => <div class={`tab ${active() === index() ? "active" : ""}`}><button onClick={() => { setActive(index()); if (view.kind === "type") void loadType(view.signature!); }}>{view.kind === "play" ? <Sparkles size={15}/> : view.kind === "type" ? <ListTree size={15}/> : view.kind === "functions" || view.kind === "function" ? <Braces size={15}/> : <BookOpen size={15}/>}<span>{view.title}</span></button><Show when={index() > 0}><button class="tab-close" aria-label={`Close ${view.title}`} onClick={() => close(index())}><X size={13}/></button></Show></div>}</For></div>
        <Show when={current()?.kind === "play"}><div class="play">
          <div class="pane-head"><div><div class="eyebrow">HTML playground</div><h2>Try a template</h2></div><button class="primary icon-button" disabled={busy()} onClick={() => void evaluate()}><Play size={16} fill="currentColor"/>{busy() ? "Evaluating…" : "Evaluate"}</button></div>
          <div class="play-grid" style={`grid-template-columns:${sourcePercent()}% 10px minmax(0, 1fr)`}><section class="pane"><h3><FileCode2 size={15}/>Template source</h3><SourceEditor value={source()} onChange={setSource}/></section>
            <div class="splitter play-splitter" role="separator" aria-label="Resize template and preview" aria-orientation="vertical" onPointerDown={resizePlay}/>
            <section class="pane result"><h3><Sparkles size={15}/>Rendered result</h3><iframe title="Rendered template" sandbox="" srcdoc={html()}/></section></div>
          <details class="html-source"><summary><Code2 size={15}/>Generated HTML</summary><pre>{html()}</pre></details>
        </div></Show>
        <Show when={current()?.kind === "type"}><div class="detail"><div class="breadcrumbs"><For each={current().trail ?? []}>{(crumb, index) => <><Show when={index() > 0}><ChevronRight size={13}/></Show><button onClick={() => open({ kind: "type", title: crumb.label, signature: crumb.signature, path: crumb.path, trail: current().trail?.slice(0, index() + 1) })}>{crumb.label}</button></>}</For></div><div class="eyebrow">{type()?.kind ?? "Type"} · {type()?.signature}</div><h2>{type()?.name ?? "Loading…"}</h2>
          <Show when={current().path}><div class="expression"><span>Expression path</span><code>{`\${${current().path}}`}</code><button class="icon-button" onClick={() => void navigator.clipboard.writeText(`\${${current().path}}`)}><Copy size={14}/>Copy</button></div></Show>
          <Show when={current().propertyDescription}><p class="property-context"><strong>At {current().path}</strong>{current().propertyDescription}</p></Show>
          <p>{type()?.description}</p>
          <Show when={type()?.properties && list<ExplateProperty>(type()?.properties).length}><h3>Properties</h3><div class="property-table-wrap"><table class="property-table"><colgroup><col style={`width:${propertyNameWidth()}px`}/><col style={`width:${propertyTypeWidth()}px`}/><col/></colgroup><thead><tr><th>Property<span class="column-resizer" onPointerDown={event => resizeProperty(event, "name")}/></th><th>Type<span class="column-resizer" onPointerDown={event => resizeProperty(event, "type")}/></th><th>Description</th></tr></thead><tbody><For each={list<ExplateProperty>(type()?.properties)}>{property => <tr onClick={() => followProperty(property.name, property.typeSignature, property.description)}><td><strong>{property.name}</strong></td><td><code>{property.typeSignature.split(".").pop()}</code></td><td>{property.description}</td></tr>}</For></tbody></table></div></Show>
          <Show when={type()?.enumConstants && list<ExplateEnumConstant>(type()?.enumConstants).length}><h3>Values</h3><div class="property-list"><For each={list<ExplateEnumConstant>(type()?.enumConstants)}>{item => <div class="enum"><strong>{item.name}</strong><small>{item.description}</small></div>}</For></div></Show>
          <Show when={type()?.elementType}><button class="aside-action" onClick={() => open({ kind: "type", title: "Element", signature: type()!.elementType, path: current().path })}><ListTree size={16}/>Explore element type <ChevronRight class="trailing" size={15}/></button></Show>
        </div></Show>
        <Show when={current()?.kind === "functions"}><div class="detail"><div class="eyebrow">Available for this use case</div><h2>Functions and instructions</h2><label class="search-wrap"><Search size={16}/><input class="search" placeholder="Filter functions" value={filter()} onInput={event => setFilter(event.currentTarget.value)}/></label>
          <div class="function-list"><For each={visibleFunctions()}>{item => <button class="function-card" onClick={() => open({ kind: "function", title: item.name, signature: item.typeSignature })}><div><span class="tag">{item.kind}</span><strong>{item.name}</strong></div><p>{item.description}</p><code>{item.exampleSyntax}</code><Show when={list<ExplateProperty>(item.arguments_).length}><small>Arguments: {list<ExplateProperty>(item.arguments_).map(arg => arg.name).join(", ")}</small></Show></button>}</For></div>
        </div></Show>
        <Show when={current()?.kind === "function"}><div class="detail"><div class="eyebrow">{activeFunction()?.kind ?? "Function"} · {activeFunction()?.typeSignature}</div><h2>{activeFunction()?.name}</h2><p>{activeFunction()?.description}</p><div class="expression"><span>Example syntax</span><code>{activeFunction()?.exampleSyntax}</code><button class="icon-button" onClick={() => void navigator.clipboard.writeText(activeFunction()?.exampleSyntax ?? "")}><Copy size={14}/>Copy</button></div><Show when={list<ExplateProperty>(activeFunction()?.arguments_).length}><h3>Arguments</h3><div class="property-table-wrap"><table class="property-table"><thead><tr><th>Name</th><th>Type</th><th>Description</th></tr></thead><tbody><For each={list<ExplateProperty>(activeFunction()?.arguments_)}>{argument => <tr><td><strong>{argument.name}</strong></td><td><code>{argument.typeSignature}</code></td><td>{argument.description}</td></tr>}</For></tbody></table></div></Show></div></Show>
        <Show when={current()?.kind === "guide"}><div class="detail guide"><div class="eyebrow">Language guide</div><h2>From model to document</h2><p>A use case defines an input type, its model, available template functions and a projection. The example input is evaluated on the server.</p><h3>Expressions</h3><p><code>{"${input.customer.firstName}"}</code> emits a value. Follow properties in the Input tab to assemble a path.</p><h3>Instructions</h3><p><code>%(for-each input.lines line)</code> starts a block; <code>%(end)</code> closes it. The Functions tab reflects the evaluators registered for this use case.</p><h3>Document formats</h3><p>HTML is the first playground. DOCX will use a file exchange with Word or OnlyOffice while sharing the same use case registry and evaluation model.</p></div></Show>
      </section>
    </section>
  </main>;
}
