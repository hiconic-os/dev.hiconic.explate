import { evaluateTemplate, parseTemplate, validateExpression, type PlateReason, type PlateTypeCatalog } from "@dev.hiconic/platescript";
import type { ExplateEnumConstant, ExplateProperty, ExplateType, ExplateUseCase } from "@dev.hiconic/explate_explate-api-model";
import type { ExplateDiagnostic } from "./api";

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

export function evaluateInBrowser(source: string, useCase: ExplateUseCase, types: ExplateType[],
  validateOnly = false, dialect: "classic" | "modern" = "modern"): BrowserResult {
  if (dialect !== "modern") return { diagnostics: [], reason: "Browser evaluation supports modern PlateScript only; use server evaluation for classic syntax" };
  if (!types.some(type => type.signature === useCase.inputType))
    return { diagnostics: [], reason: "Input model is still loading; retry browser evaluation shortly" };
  const parsed = parseTemplate(source);
  if (parsed.reasons.length) return { diagnostics: diagnostics(parsed.reasons), reason: parsed.reasons[0].text };
  const model = catalog(types);
  const validation = parsed.value!.segments.flatMap(segment => segment.kind === "text" ? []
    : validateExpression(segment.expression, useCase.inputType, model));
  if (validation.length) return { diagnostics: diagnostics(validation), reason: validation[0].text };
  if (validateOnly) return { diagnostics: [] };
  try {
    const input = exampleInput(useCase.exampleInput ?? "null");
    const evaluated = evaluateTemplate(parsed.value!, { input, inputType: useCase.inputType, types: model,
      locale: useCase.defaultLocale ?? undefined, zone: useCase.defaultZoneId ?? undefined,
      projectTemporal: (original, shifted) => ({ ...(original as Record<string, unknown>), value: shifted }) }, "html");
    return evaluated.reasons.length ? { diagnostics: diagnostics(evaluated.reasons), reason: evaluated.reasons[0].text }
      : { html: evaluated.value, diagnostics: [] };
  } catch (error) {
    return { diagnostics: [], reason: error instanceof Error ? error.message : String(error) };
  }
}
