import { For, Show, createSignal, createUniqueId, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";
import { Check, ChevronDown } from "lucide-solid";

export type SelectOption = { value: string; label: string };

export function StyledSelect(props: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label: string;
  title?: string;
  class?: string;
}) {
  let trigger!: HTMLButtonElement;
  let menu: HTMLDivElement | undefined;
  const id = createUniqueId();
  const [expanded, setExpanded] = createSignal(false);
  const [active, setActive] = createSignal(0);
  const [position, setPosition] = createSignal({ top: 0, left: 0, width: 0, maxHeight: 280 });
  const selectedLabel = () => props.options.find(option => option.value === props.value)?.label ?? props.value;

  function close() { setExpanded(false); }
  function open() {
    if (!props.options.length) return;
    const bounds = trigger.getBoundingClientRect();
    const below = window.innerHeight - bounds.bottom;
    const above = bounds.top;
    const height = Math.min(280, Math.max(100, Math.max(below, above) - 12));
    const upward = below < Math.min(220, height) && above > below;
    const labelWidth = Math.max(...props.options.map(option => option.label.length)) * 7.3 + 42;
    const width = Math.min(window.innerWidth - 16, Math.max(bounds.width, Math.min(320, labelWidth)));
    setPosition({
      top: upward ? Math.max(8, bounds.top - height - 5) : bounds.bottom + 5,
      left: Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8)),
      width, maxHeight: height
    });
    setActive(Math.max(0, props.options.findIndex(option => option.value === props.value)));
    setExpanded(true);
  }
  function choose(index: number) {
    const option = props.options[index];
    if (!option) return;
    props.onChange(option.value);
    close(); trigger.focus();
  }
  function move(delta: number) {
    if (!expanded()) { open(); return; }
    const count = props.options.length;
    setActive(index => (index + delta + count) % count);
    requestAnimationFrame(() => menu?.querySelector(`[data-index="${active()}"]`)?.scrollIntoView({ block: "nearest" }));
  }
  function keydown(event: KeyboardEvent) {
    switch (event.key) {
      case "ArrowDown": event.preventDefault(); move(1); break;
      case "ArrowUp": event.preventDefault(); move(-1); break;
      case "Home": if (expanded()) { event.preventDefault(); setActive(0); } break;
      case "End": if (expanded()) { event.preventDefault(); setActive(props.options.length - 1); } break;
      case "Enter": case " ": event.preventDefault(); if (expanded()) choose(active()); else open(); break;
      case "Escape": if (expanded()) { event.preventDefault(); close(); } break;
      case "Tab": close(); break;
    }
  }
  onMount(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.contains(target) && !menu?.contains(target)) close();
    };
    const scroll = (event: Event) => { if (!menu?.contains(event.target as Node)) close(); };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", scroll, true);
    onCleanup(() => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", scroll, true);
    });
  });

  return <div class={`styled-select ${props.class ?? ""}`}>
    <button ref={trigger} type="button" class="styled-select-trigger" role="combobox" aria-label={props.label}
      aria-haspopup="listbox" aria-controls={`${id}-list`} aria-expanded={expanded()}
      aria-activedescendant={expanded() ? `${id}-option-${active()}` : undefined}
      title={props.title ?? props.label} onClick={() => expanded() ? close() : open()} onKeyDown={keydown}>
      <span>{selectedLabel()}</span><ChevronDown size={15} aria-hidden="true"/>
    </button>
    <Show when={expanded()}><Portal><div ref={menu} id={`${id}-list`} class="styled-select-menu" role="listbox"
      aria-label={props.label} style={`top:${position().top}px;left:${position().left}px;width:${position().width}px;max-height:${position().maxHeight}px`}>
      <For each={props.options}>{(option, index) => <button type="button" id={`${id}-option-${index()}`}
        class={`styled-select-option ${active() === index() ? "active" : ""}`} role="option"
        aria-selected={props.value === option.value} data-index={index()}
        onPointerDown={event => event.preventDefault()} onMouseEnter={() => setActive(index())}
        onClick={() => choose(index())}><span>{option.label}</span><Show when={props.value === option.value}><Check size={15}/></Show></button>}</For>
    </div></Portal></Show>
  </div>;
}
