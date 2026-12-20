import type { ExplateFunction, ExplateProperty, ExplateType } from "@dev.hiconic/explate_explate-api-model";
import type { TemplateLink } from "./templateNavigation";

const list = <T,>(value: Iterable<T> | null | undefined): T[] => value ? Array.from(value) : [];

function pathType(path: string, root: string | undefined, types: ExplateType[]): string | undefined {
  let signature = root;
  for (const step of path.split(".").slice(1)) {
    const owner = types.find(type => type.signature === signature) ??
      types.find(type => type.signature === signature?.match(/^(?:list|set)<(.+)>$/)?.[1]);
    signature = list<ExplateProperty>(owner?.properties).find(property => property.name === step)?.typeSignature;
  }
  return signature;
}

export function hoverLines(link: TemplateLink, word: string, root: string | undefined,
    types: ExplateType[], functions: ExplateFunction[]): string[] {
  if (link.typeSignature) return [word, link.typeSignature];
  if (link.path) {
    const signature = pathType(link.path, root, types);
    const element = signature?.match(/^(?:list|set)<(.+)>$/)?.[1];
    return [word, ...(signature ? [word !== link.path.split(".").at(-1) && element ? element : signature] : []), link.path];
  }
  if (link.signature) {
    const definition = functions.find(item => item.typeSignature === link.signature) ??
      types.flatMap(type => list<ExplateFunction>(type.memberFunctions)).find(item => item.typeSignature === link.signature);
    return [word, ...(definition?.resultType ? [definition.resultType] : []), link.signature];
  }
  return link.declarationFrom !== undefined ? [word] : [];
}
