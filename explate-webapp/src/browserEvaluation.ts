import { evaluateTemplateAsync, expandHtmlStructure, parseTemplate, validateExpression, type PlateFunction, type PlateReason, type PlateTypeCatalog } from "@dev.hiconic/platescript";
import type { ExplateCaseEnvelope, ExplateEnumConstant, ExplateFunction, ExplateProperty, ExplateType, ExplateUseCase } from "@dev.hiconic/explate_explate-api-model";
import type { ExplateCaseSource, ExplateDiagnostic } from "./api";

export type BrowserResult = { html?: string; diagnostics: ExplateDiagnostic[]; reason?: string };

function catalog(types: ExplateType[]): PlateTypeCatalog {
  const known = new Map(types.map(type => [type.signature, type]));
  return { resolve(signature) {
    const type = known.get(signature);
    if (!type) return undefined;
    return {
      signature,
      kind: type.kind === "enum" ? "enum" : type.kind === "entity" ? "entity" : "scalar",
      properties: Object.fromEntries(Array.from(type.properties as Iterable<ExplateProperty> ?? [], property => [property.name, property.typeSignature])),
      constants: Array.from(type.enumConstants as Iterable<ExplateEnumConstant> ?? [], constant => constant.name)
    };
  } };
}

// The catalog carries a JSON encoded GM graph. Keep its type signature for member dispatch,
// and restore dates that the Java marshaller encoded as ISO strings.
export function exampleInput(json: string): unknown {
  const identities = new Map<string, Record<string, unknown>>();
  const convert = (value: unknown): unknown => {
    if (typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)$/.test(value)) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) return date;
    }
    if (Array.isArray(value)) return value.map(convert);
    if (!value || typeof value !== "object") return value;
    const object = value as Record<string, unknown>;
    if (object._ref !== undefined) return identities.get(String(object._ref)) ?? null;
    const result: Record<string, unknown> = {};
    if (object._id !== undefined) identities.set(String(object._id), result);
    if (typeof object._type === "string") result.__plateType = object._type;
    for (const [name, content] of Object.entries(object)) if (!name.startsWith("_")) result[name] = convert(content);
    return result;
  };
  return convert(JSON.parse(json));
}

function diagnostics(reasons: PlateReason[]): ExplateDiagnostic[] {
  return reasons.map(reason => ({ from: reason.range.from, to: reason.range.to, message: `${reason.type}: ${reason.text}` }));
}

export async function evaluateInBrowser(source: string, useCase: ExplateUseCase, types: ExplateType[],
  validateOnly = false, availableFunctions: ExplateFunction[] = [],
  envelope?: ExplateCaseEnvelope, caseSource?: ExplateCaseSource): Promise<BrowserResult> {
  if (!types.some(type => type.signature === useCase.inputType))
    return { diagnostics: [], reason: `Input type ${useCase.inputType} is unavailable in the browser model catalog` };
  const parsed = parseTemplate(expandHtmlStructure(source));
  if (parsed.reasons.length) return { diagnostics: diagnostics(parsed.reasons), reason: parsed.reasons[0].text };
  const model = catalog(types);
  const validation = parsed.value!.segments.flatMap(segment => segment.kind === "text" || segment.kind === "instruction" ? []
    : validateExpression(segment.expression, useCase.inputType, model));
  if (validation.length) return { diagnostics: diagnostics(validation), reason: validation[0].text };
  if (validateOnly) return { diagnostics: [] };
  try {
    const input = envelope?.exampleInput ?? exampleInput(useCase.exampleInput ?? "null");
    const resourceKeys = new WeakMap<object, string>();
    const dataUrls = new Map<string, Promise<string>>();
    for (const entry of envelope?.resources ?? []) if (entry.resource) resourceKeys.set(entry.resource, entry.key);
    const reflected = new Map(types.map(type => [type.signature, type]));
    const readProperty = (owner: unknown, name: string): unknown => {
      const object = owner as Record<string, unknown>;
      const value = object[name];
      const signature = object.__plateType ?? (typeof object.entityType === "function"
        ? (object.entityType() as { getTypeSignature(): string }).getTypeSignature() : "");
      const type = reflected.get(String(signature)) ?? (owner === input ? reflected.get(useCase.inputType) : undefined);
      const property = Array.from(type?.properties as Iterable<ExplateProperty> ?? []).find(item => item.name === name);
      if (property?.typeSignature.startsWith("set<") && Array.isArray(value)) return object[name] = new Set(value);
      if (property?.typeSignature.startsWith("map<") && value && typeof value === "object" && !Array.isArray(value)
        && !(value instanceof Map)) return object[name] = new Map(Object.entries(value));
      const date = value instanceof Date ? value
        : value && typeof (value as { toJsDate?: unknown }).toJsDate === "function"
          ? (value as { toJsDate(): Date }).toJsDate() : undefined;
      if (!date) return value;
      if (!property?.storageTypeSignature || !property.typeSignature.startsWith("dev.hiconic.temporal.model.")) return date;
      return { __plateType: property.typeSignature, value: date,
        zoneId: property.timeZoneless ? undefined : useCase.defaultZoneId ?? "UTC" };
    };
    const functions: PlateFunction[] = availableFunctions.filter(item => item.implementationSource).map(item => ({
      name: item.name, receiverType: item.kind === "member" ? item.receiverType ?? undefined : undefined,
      parameters: Array.from(item.positionalArguments ?? []),
      parameterTypes: Array.from(item.positionalArguments ?? []).map(name =>
        Array.from(item.arguments_ as Iterable<ExplateProperty> ?? []).find(argument => argument.name === name)?.typeSignature ?? "object"),
      resultType: item.resultType ?? undefined, operator: item.operatorSymbol ?? undefined,
      kind: item.kind === "instruction" ? "instruction" : "function", source: item.implementationSource!
    }));
    const evaluated = await evaluateTemplateAsync(parsed.value!, { input, inputType: useCase.inputType, types: model,
      functions,
      locale: useCase.defaultLocale ?? undefined, zone: useCase.defaultZoneId ?? undefined,
      datePattern: useCase.defaultDatePattern ?? undefined,
      temporalDatePattern: useCase.defaultTemporalDatePattern ?? undefined,
      temporalTimePattern: useCase.defaultTemporalTimePattern ?? undefined,
      temporalDateTimePattern: useCase.defaultTemporalDateTimePattern ?? undefined,
      numberPattern: useCase.defaultNumberPattern ?? undefined,
      readProperty,
      resourceDataUrl: resource => {
        if (!caseSource || !resource || typeof resource !== "object") throw new Error("No resource source is available");
        const key = resourceKeys.get(resource);
        if (!key) throw new Error("Resource is not part of the selected Explate case");
        let pending = dataUrls.get(key);
        if (!pending) {
          pending = (async () => {
            const resourceSource = (resource as { resourceSource?: unknown }).resourceSource;
            let blob: Blob;
            if (caseSource.kind === "api" && resourceSource) {
              const [{ hc }, { TransientSource }] = await Promise.all([
                import("@dev.hiconic/hc-js-base"), import("@dev.hiconic/gm_transient-resource-model")
              ]);
              blob = TransientSource.isInstance(resourceSource)
                ? hc.resources.hasBlob(resourceSource as Parameters<typeof hc.resources.hasBlob>[0])
                : await caseSource.resource(useCase.useCaseId, key);
            } else blob = await caseSource.resource(useCase.useCaseId, key);
            if (blob.size > 16 * 1024 * 1024) throw new Error("Resource is too large for a data URL (limit: 16 MiB)");
            const mime = (resource as { mimeType?: string }).mimeType || blob.type || "application/octet-stream";
            if (!/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(mime))
              throw new Error("Resource dataUrl() requires a valid MIME type without parameters");
            return new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onerror = () => reject(reader.error ?? new Error("Could not read Explate resource"));
              reader.onload = () => resolve(String(reader.result));
              reader.readAsDataURL(new Blob([blob], { type: mime }));
            });
          })();
          dataUrls.set(key, pending);
        }
        return pending;
      },
      projectTemporal: (original, shifted) => ({ ...(original as Record<string, unknown>), value: shifted }) }, "html");
    return evaluated.reasons.length ? { diagnostics: diagnostics(evaluated.reasons), reason: evaluated.reasons[0].text }
      : { html: evaluated.value, diagnostics: [] };
  } catch (error) {
    return { diagnostics: [], reason: error instanceof Error ? error.message : String(error) };
  }
}
