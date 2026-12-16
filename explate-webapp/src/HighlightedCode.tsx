import { For } from "solid-js";
import { highlightCode } from "./highlightCode";

export function HighlightedCode(props: { source: string; class?: string }) {
  return <pre class={`highlighted-code ${props.class ?? ""}`}><code><For each={highlightCode(props.source)}>{token =>
    <span class={`code-${token.kind}`}>{token.text}</span>
  }</For></code></pre>;
}
