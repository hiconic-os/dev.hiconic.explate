import { strFromU8, unzipSync } from "fflate";
import type { ExplateCatalog, ExplateDocumentResult, ExplateFunctions, ExplateHtmlResult, ExplateModels, ExplateType, ExplateUseCase } from "@dev.hiconic/explate_explate-api-model";
import type { ExplateCaseSource } from "./api";
import { ExplateRequestError } from "./api";
import { evaluateInBrowser } from "./browserEvaluation";
import { decodeGmJson, decodeModelJson } from "./gmJson";

type Manifest = { formatVersion: number; caseIds: string[] };

/** File transport for the same model -> definition -> example phases as the API source. */
export class ArchiveCaseSource implements ExplateCaseSource {
  readonly kind = "archive";
  private readonly cases = new Map<string, ExplateUseCase>();
  private readonly types = new Map<string, Map<string, ExplateType>>();
  private readonly files: Record<string, Uint8Array>;

  private constructor(files: Record<string, Uint8Array>) {
    this.files = files;
    const manifest = JSON.parse(this.read("manifest.json")) as Manifest;
    if (manifest.formatVersion !== 1 || !Array.isArray(manifest.caseIds) || !manifest.caseIds.length)
      throw new Error("Unsupported or empty Explate archive");
    for (const id of manifest.caseIds) {
      if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`Invalid case ID in archive: ${id}`);
      const prefix = `cases/${id}/`;
      const definition = decodeGmJson<ExplateUseCase>(this.read(prefix + "definition.json"));
      if (definition.useCaseId !== id) throw new Error(`Case ID mismatch in ${prefix}definition.json`);
      definition.documentPreviewAvailable = false;
      this.cases.set(id, definition);
      const descriptions = decodeGmJson<ExplateType[]>(this.read(prefix + "types.json"));
      this.types.set(id, new Map(descriptions.map(type => [type.signature, type])));
    }
  }

  static async open(file: File): Promise<ArchiveCaseSource> {
    if (file.size > 30_000_000) throw new Error("Explate archive exceeds 30 MB");
    let totalSize = 0;
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter(entry) {
      if (!/^(manifest\.json|cases\/[a-z][a-z0-9-]*\/(models\/(input|instructions)|definition|functions|types)\.json)$/.test(entry.name))
        throw new Error(`Unexpected Explate archive entry: ${entry.name}`);
      totalSize += entry.originalSize;
      if (totalSize > 100_000_000) throw new Error("Expanded Explate archive exceeds 100 MB");
      return true;
    } });
    return new ArchiveCaseSource(files);
  }

  private read(path: string): string {
    const data = this.files[path];
    if (!data) throw new Error(`Missing Explate archive entry: ${path}`);
    return strFromU8(data);
  }

  private requireCase(id: string): ExplateUseCase {
    const result = this.cases.get(id);
    if (!result) throw new Error(`Unknown Explate case: ${id}`);
    return result;
  }

  async catalog(): Promise<ExplateCatalog> {
    return { useCases: [...this.cases.values()], documents: [] } as ExplateCatalog;
  }
  async models(id: string): Promise<ExplateModels> {
    this.requireCase(id);
    const prefix = `cases/${id}/models/`;
    return { inputModel: decodeModelJson(this.read(prefix + "input.json")),
      instructionModel: decodeModelJson(this.read(prefix + "instructions.json")) } as ExplateModels;
  }
  async type(id: string, signature: string): Promise<ExplateType> {
    this.requireCase(id);
    const result = this.types.get(id)?.get(signature);
    if (!result) throw new Error(`Type ${signature} is not in this archive`);
    return result;
  }
  async functions(id: string): Promise<ExplateFunctions> {
    this.requireCase(id);
    return decodeGmJson<ExplateFunctions>(this.read(`cases/${id}/functions.json`));
  }
  async html(id: string, source: string, dialect: "classic" | "modern"): Promise<ExplateHtmlResult> {
    const result = evaluateInBrowser(source, this.requireCase(id), [...this.types.get(id)!.values()], false, dialect);
    if (result.reason) throw new ExplateRequestError(result.reason, result.diagnostics);
    return { generatedHtml: result.html ?? "" } as ExplateHtmlResult;
  }
  async validate(id: string, source: string, dialect: "classic" | "modern"): Promise<boolean> {
    const result = evaluateInBrowser(source, this.requireCase(id), [...this.types.get(id)!.values()], true, dialect);
    if (result.reason) throw new ExplateRequestError(result.reason, result.diagnostics);
    return true;
  }
  async document(): Promise<ExplateDocumentResult> {
    throw new Error("Word evaluation requires an Explate server");
  }
}
