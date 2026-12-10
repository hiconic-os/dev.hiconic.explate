import { EvaluateExplateHtml, GetExplateCatalog, GetExplateFunctions, GetExplateType,
  type ExplateCatalog, type ExplateFunctions, type ExplateHtmlResult, type ExplateType } from "@dev.hiconic/explate_explate-api-model";
import { remote } from "@dev.hiconic/tf.js_hc-js-api";

export class ExplateApi {
  private readonly evaluator;
  constructor(servicesUrl: string) {
    this.evaluator = remote.connect(new URL(servicesUrl, window.location.origin).toString().replace(/\/$/, ""))
      .evaluatorBuilder().setDefaultDomain("explate").build();
  }
  catalog() { return this.evaluate<ExplateCatalog>(GetExplateCatalog.create()); }
  type(useCaseId: string, typeSignature: string) {
    const request = GetExplateType.create(); request.useCaseId = useCaseId; request.typeSignature = typeSignature;
    return this.evaluate<ExplateType>(request);
  }
  functions(useCaseId: string) {
    const request = GetExplateFunctions.create(); request.useCaseId = useCaseId;
    return this.evaluate<ExplateFunctions>(request);
  }
  html(useCaseId: string, source: string) {
    const request = EvaluateExplateHtml.create(); request.useCaseId = useCaseId; request.source = source;
    return this.evaluate<ExplateHtmlResult>(request);
  }
  private async evaluate<T>(request: { EvalAndGetReasoned(evaluator: unknown): Promise<any> }): Promise<T> {
    const result = await request.EvalAndGetReasoned(this.evaluator);
    if (result.isUnsatisfied()) {
      const reason = result.whyUnsatisfied();
      throw new Error(reason?.Stringify?.() ?? reason?.asString?.() ?? String(reason));
    }
    return result.get() as T;
  }
}

export async function connect(): Promise<ExplateApi> {
  const response = await fetch("./runtime-config.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`Runtime configuration: HTTP ${response.status}`);
  const config = await response.json() as { servicesUrl: string };
  return new ExplateApi(config.servicesUrl);
}
