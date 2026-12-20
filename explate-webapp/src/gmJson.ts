import "@dev.hiconic/gm_meta-model";
import { hc } from "@dev.hiconic/hc-js-base";
import type { GmMetaModel } from "@dev.hiconic/gm_meta-model";

type JsonRecord = Record<string, unknown>;
const record = (value: unknown): value is JsonRecord => value !== null && typeof value === "object" && !Array.isArray(value);
const special = new Set(["set", "flatmap", "map", "date", "long", "decimal", "float", "double"]);

/** Decode the JSON assembly emitted by JsonStreamMarshaller using already installed GM types. */
export function decodeGmJson<T>(json: string): T {
  const root: unknown = JSON.parse(json);
  const identities = new Map<string, unknown>();
  const instances = new WeakMap<JsonRecord, unknown>();
  const filled = new WeakSet<JsonRecord>();
  const reflection = hc.getTypeReflection();

  function prepare(value: unknown): void {
    if (Array.isArray(value)) { value.forEach(prepare); return; }
    if (!record(value)) return;
    const signature = value._type;
    if (typeof signature === "string" && !special.has(signature)) {
      const type = reflection.findEntityType(signature);
      if (type) {
        const entity = type.create();
        instances.set(value, entity);
        if (value._id !== undefined) identities.set(String(value._id), entity);
      }
    }
    Object.values(value).forEach(prepare);
  }

  function materialize(value: unknown, expected?: any): unknown {
    if (Array.isArray(value)) {
      const elementType = expected?.getCollectionElementType?.();
      const items = value.map(item => materialize(item, elementType));
      if (expected?.getTypeSignature?.().startsWith("set<")) {
        const set = expected.createPlain();
        items.forEach(item => set.add(item));
        return set;
      }
      if (expected?.getTypeSignature?.().startsWith("list<")) {
        const list = expected.createPlain();
        items.forEach(item => list.add(item));
        return list;
      }
      return items;
    }
    if (!record(value)) {
      if (typeof value === "string" && expected?.isEnum?.()) return expected.getConstant(value);
      if (typeof value === "string" && expected?.getTypeSignature?.() === "date") return hc.Date.fromJsDate(new Date(value));
      if (typeof value === "number" && ["integer", "long", "float", "decimal"].includes(expected?.getTypeSignature?.()))
        return expected.instanceFromString(String(value));
      return value;
    }
    if (value._ref !== undefined) {
      const target = identities.get(String(value._ref));
      if (!target) throw new Error(`Unknown GM JSON reference ${String(value._ref)}`);
      return target;
    }
    const signature = value._type;
    if (signature === "date") return hc.Date.fromJsDate(new Date(String(value.value)));
    if (signature === "long" || signature === "decimal") return String(value.value);
    if (signature === "float" || signature === "double") return Number(value.value);
    if (signature === "set") return new Set((value.value as unknown[] ?? []).map(item => materialize(item)));
    if (signature === "flatmap" || signature === "map") {
      const entries = value.value as unknown[] ?? [];
      const result = expected?.createPlain?.() ?? new Map();
      for (let index = 0; index < entries.length; index += 2)
        expected?.createPlain
          ? result.put(materialize(entries[index], expected?.getKeyType?.()), materialize(entries[index + 1], expected?.getValueType?.()))
          : result.set(materialize(entries[index]), materialize(entries[index + 1]));
      return result;
    }
    if (typeof signature === "string") {
      const entity = instances.get(value);
      if (entity) {
        if (filled.has(value)) return entity;
        filled.add(value);
        const type = reflection.findEntityType(signature);
        for (const [name, content] of Object.entries(value)) {
          if (name.startsWith("_")) continue;
          const property = type.findProperty(name);
          if (!property) throw new Error(`Unknown property ${signature}.${name} in GM JSON`);
          property.setDirect(entity, materialize(content, property.getType()));
        }
        return entity;
      }
      const enumType = reflection.findEnumType(signature);
      if (enumType) return enumType.getConstant(String(value.value));
      throw new Error(`GM JSON type ${signature} is unavailable in this browser`);
    }
    if (expected?.getKeyType && expected?.getValueType) {
      const result = expected.createPlain();
      for (const [name, content] of Object.entries(value))
        result.put(materialize(name, expected.getKeyType()), materialize(content, expected.getValueType()));
      return result;
    }
    return Object.fromEntries(Object.entries(value).map(([name, content]) => [name, materialize(content)]));
  }

  prepare(root);
  return materialize(root) as T;
}

export function decodeModelJson(json: string): GmMetaModel {
  const model = decodeGmJson<GmMetaModel>(json);
  if (!model || !model.name) throw new Error("Archive entry is not a GM model");
  return model;
}
