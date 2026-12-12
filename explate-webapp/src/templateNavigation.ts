import type { ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import { functionReferences, templateRanges, unquoted } from "./templateSyntax";

export type TemplateLink = { from: number; to: number; path?: string; signature?: string };
export type TemplateCompletion = { from: number; options: { label: string; detail?: string; type: "property" | "function" }[] };

const list = <T,>(value: Iterable<T> | null | undefined): T[] => value ? Array.from(value) : [];
const element = (signature: string) => signature.match(/<([^,>]+)/)?.[1] ?? signature;

export function bindingsAt(source: string, position: number, external: Record<string, string> = {}): Map<string, string> {
  const scopes: Map<string, string>[] = [new Map([["input", "input"], ...Object.entries(external)])];
  for (const range of templateRanges(source.slice(0, position))) {
    if (range.kind !== "instruction" || range.to >= position) continue;
    const code = unquoted(source.slice(range.from, range.to)).trim();
    if (/^end\b/.test(code)) { if (scopes.length > 1) scopes.pop(); continue; }
    const outer = (name: string) => {
      for (let index = scopes.length - 1; index >= 0; index--) {
        const path = scopes[index].get(name);
        if (path) return path;
      }
      return undefined;
    };
    const loop = code.match(/^for-each\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s+([A-Za-z_]\w*)(?:\s+promote\s*:.*)?$/);
    if (loop) {
      const [root, ...parts] = loop[1].split(".");
      const base = outer(root);
      scopes.push(new Map(base ? [[loop[2], [base, ...parts].join(".")]] : []));
    } else if (/^(?:if|for-each-entry)\b/.test(code)) scopes.push(new Map());
  }
  return new Map(scopes.flatMap(scope => [...scope]));
}

export function canonicalPath(path: string, bindings: Map<string, string>): string | undefined {
  const [root, ...parts] = path.split(".");
  const base = bindings.get(root);
  return base ? [base, ...parts].join(".") : undefined;
}

export function linksIn(source: string, functions: ExplateFunction[], external: Record<string, string> = {}): TemplateLink[] {
  const references = functionReferences(source, functions);
  const links: TemplateLink[] = references.map(item => ({ ...item }));
  for (const range of templateRanges(source)) {
    const code = unquoted(source.slice(range.from, range.to));
    const bindings = bindingsAt(source, range.from - 2, external);
    for (const match of code.matchAll(/\b[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\b/g)) {
      const offset = match.index ?? 0;
      if (code[offset - 1] === ".") continue;
      const wordFrom = range.from + offset;
      if (references.some(item => wordFrom >= item.from && wordFrom < item.to)) continue;
      if (!canonicalPath(match[0], bindings)) continue;
      let segmentFrom = wordFrom;
      const parts = match[0].split(".");
      for (let index = 0; index < parts.length; index++) {
        const segment = parts[index];
        links.push({ from: segmentFrom, to: segmentFrom + segment.length,
          path: canonicalPath(parts.slice(0, index + 1).join("."), bindings) });
        segmentFrom += segment.length + 1;
      }
    }
  }
  return links;
}

export async function completionAt(source: string, position: number, rootType: string | undefined,
    modelTypes: ExplateType[], functions: ExplateFunction[], resolveType?: (signature: string) => Promise<ExplateType>,
    external: Record<string, string> = {}): Promise<TemplateCompletion | undefined> {
  const active = templateRanges(source.slice(0, position)).at(-1);
  if (!active || active.to !== position) return;
  const code = unquoted(source.slice(active.from, position));
  const path = code.match(/(?:^|[^\w.])([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\.([A-Za-z_]\w*)?$/);
  const canonical = path && canonicalPath(path[1], bindingsAt(source, active.from - 2, external));
  if (path && canonical) {
    let signature = rootType;
    for (const part of canonical.split(".").slice(1)) {
      const type = modelTypes.find(item => item.signature === signature) ??
        (signature && resolveType ? await resolveType(signature).catch(() => undefined) : undefined);
      signature = element(list<ExplateProperty>(type?.properties).find(item => item.name === part)?.typeSignature ?? "");
    }
    const type = modelTypes.find(item => item.signature === signature) ??
      (signature && resolveType ? await resolveType(signature).catch(() => undefined) : undefined);
    const options = list<ExplateProperty>(type?.properties).map(item => ({ label: item.name, detail: item.typeSignature,
      type: "property" as const }));
    return options.length ? { from: position - (path[2]?.length ?? 0), options } : undefined;
  }
  const call = code.match(/^\s*\(?([\w-]*)$/);
  if (call) {
    const options = list(functions).filter(item => (active.kind === "instruction") === (item.kind === "instruction"))
      .map(item => ({ label: item.name, detail: item.exampleSyntax, type: "function" as const }));
    return options.length ? { from: position - call[1].length, options } : undefined;
  }
}
