import { EvaluateExplateHtml, EvaluateExplateDocument, ValidateExplateHtml, GetExplateArchive, GetExplateCatalog, GetExplateCaseEnvelope, GetExplateCaseResource, GetExplateFunctions, GetExplateModels, GetExplateType,
  type ExplateArchive, type ExplateCaseEnvelope, type ExplateCatalog, type ExplateDocumentResult, type ExplateFunctions, type ExplateHtmlResult, type ExplateModels, type ExplateType } from "@dev.hiconic/explate_explate-api-model";
import { remote } from "@dev.hiconic/tf.js_hc-js-api";
import { hc } from "@dev.hiconic/hc-js-base";
import { TransientSource } from "@dev.hiconic/gm_transient-resource-model";
import type { Resource } from "@dev.hiconic/gm_resource-model";
// Register the expected reason subtypes before decoding an unsatisfied response.
import "@dev.hiconic/gm_essential-reason-model";

export type ExplateDiagnostic = { from: number; to: number; message: string };
export type RuntimeConfig = { servicesUrl: string; loginUrl?: string };
export class ExplateRequestError extends Error {
  constructor(message: string, readonly diagnostics: ExplateDiagnostic[]) { super(message); }
}

export interface ExplateCaseSource {
  readonly kind: "api" | "archive";
  archiveDownloadUrl?(useCaseId: string): string | undefined;
  catalog(): Promise<ExplateCatalog>;
  models(useCaseId: string): Promise<ExplateModels>;
  envelope(useCaseId: string): Promise<ExplateCaseEnvelope>;
  resource(useCaseId: string, key: string): Promise<Blob>;
  type(useCaseId: string, typeSignature: string): Promise<ExplateType>;
  functions(useCaseId: string): Promise<ExplateFunctions>;
  html(useCaseId: string, source: string, syntaxDialect: "classic" | "modern"): Promise<ExplateHtmlResult>;
  validate(useCaseId: string, source: string, syntaxDialect: "classic" | "modern"): Promise<boolean>;
  document(useCaseId: string, docxBase64: string): Promise<ExplateDocumentResult>;
}

function collectDiagnostics(reason: any): ExplateDiagnostic[] {
  const found: ExplateDiagnostic[] = [];
  function visit(item: any) {
    if (!item) return;
    if (typeof item.startOffset === "number" && typeof item.endOffset === "number")
      found.push({ from: item.startOffset, to: item.endOffset, message: item.text ?? "Template parse error" });
    for (const child of item.reasons ?? []) visit(child);
  }
  visit(reason);
  return found;
}

export class ExplateApi implements ExplateCaseSource {
  readonly kind = "api";
  private readonly evaluator;
  constructor(readonly config: RuntimeConfig) {
    this.evaluator = remote.connect(new URL(config.servicesUrl, window.location.origin).toString().replace(/\/$/, ""))
      .evaluatorBuilder().setDefaultDomain("explate").build();
  }
  catalog() { return this.evaluate<ExplateCatalog>(GetExplateCatalog.create()); }
  models(useCaseId: string) {
    const request = GetExplateModels.create(); request.useCaseId = useCaseId;
    return this.evaluate<ExplateModels>(request);
  }
  envelope(useCaseId: string) {
    const request = GetExplateCaseEnvelope.create(); request.useCaseId = useCaseId;
    return this.evaluate<ExplateCaseEnvelope>(request);
  }
  async resource(useCaseId: string, key: string): Promise<Blob> {
    const request = GetExplateCaseResource.create(); request.useCaseId = useCaseId; request.key = key;
    const resource = await this.evaluate<Resource>(request);
    if (!resource.resourceSource || !TransientSource.isInstance(resource.resourceSource))
      throw new Error(`Explate resource ${key} was not streamed by Web-RPC`);
    return hc.resources.hasBlob(resource.resourceSource as TransientSource);
  }
  archive(useCaseIds: string[] = []) {
    const request = GetExplateArchive.create(); request.useCaseIds = useCaseIds;
    return this.evaluate<ExplateArchive>(request);
  }
  type(useCaseId: string, typeSignature: string) {
    const request = GetExplateType.create(); request.useCaseId = useCaseId; request.typeSignature = typeSignature;
    return this.evaluate<ExplateType>(request);
  }
  functions(useCaseId: string) {
    const request = GetExplateFunctions.create(); request.useCaseId = useCaseId;
    return this.evaluate<ExplateFunctions>(request);
  }
  html(useCaseId: string, source: string, syntaxDialect: "classic" | "modern" = "classic") {
    const request = EvaluateExplateHtml.create(); request.useCaseId = useCaseId; request.source = source; request.syntaxDialect = syntaxDialect;
    return this.evaluate<ExplateHtmlResult>(request);
  }
  validate(useCaseId: string, source: string, syntaxDialect: "classic" | "modern" = "classic") {
    const request = ValidateExplateHtml.create(); request.useCaseId = useCaseId; request.source = source; request.syntaxDialect = syntaxDialect;
    return this.evaluate<boolean>(request);
  }
  document(useCaseId: string, docxBase64: string) {
    const request = EvaluateExplateDocument.create(); request.useCaseId = useCaseId; request.docxBase64 = docxBase64;
    return this.evaluate<ExplateDocumentResult>(request);
  }
  private async evaluate<T>(request: { EvalAndGetReasoned(evaluator: unknown): Promise<any> }): Promise<T> {
    const result = await request.EvalAndGetReasoned(this.evaluator);
    if (result.isUnsatisfied()) {
      const reason = result.whyUnsatisfied();
      throw new ExplateRequestError(reason?.Stringify?.() ?? reason?.asString?.() ?? String(reason), collectDiagnostics(reason));
    }
    return result.get() as T;
  }
}

export async function connect(): Promise<ExplateApi> {
  const response = await fetch("./runtime-config.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`Runtime configuration: HTTP ${response.status}`);
  const config = await response.json() as RuntimeConfig;
  return new ExplateApi(config);
}
