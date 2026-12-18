import type { PlateType, PlateTypeCatalog } from "./index.js";

/** Structural view of hiconic.js reflection. The runtime supplies the actual types. */
export interface HiconicReflectedType {
  getTypeSignature(): string;
  getTypeCode(): string | { name?: string; toString(): string };
  getProperties?(): HiconicCollection<{ getName(): string; getType(): HiconicReflectedType }>;
  getEnumValues?(): HiconicCollection<{ name(): string } | string>;
}

type HiconicCollection<T> = Iterable<T> | { toArray(): T[] };
const entries = <T>(collection: HiconicCollection<T>): T[] =>
  "toArray" in collection ? collection.toArray() : Array.from(collection);

export interface HiconicTypeReflection {
  findType(signature: string): HiconicReflectedType | null | undefined;
}

/** No copied schema: every lookup is resolved from the live hiconic.js type reflection. */
export class HiconicTypeCatalog implements PlateTypeCatalog {
  constructor(private readonly reflection: HiconicTypeReflection) {}
  resolve(signature: string): PlateType | undefined {
    const type = this.reflection.findType(signature);
    if (!type) return undefined;
    const code = String(type.getTypeCode()).toLowerCase();
    const kind = code.includes("entity") ? "entity" : code.includes("enum") ? "enum"
      : code.includes("list") || code.includes("set") || code.includes("map") ? "collection" : "scalar";
    return { signature: type.getTypeSignature(), kind,
      properties: type.getProperties ? Object.fromEntries(entries(type.getProperties()).map(property =>
        [property.getName(), property.getType().getTypeSignature()])) : undefined,
      constants: type.getEnumValues ? entries(type.getEnumValues()).map(value => typeof value === "string" ? value : value.name()) : undefined };
  }
}
