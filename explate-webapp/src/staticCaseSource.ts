import type { ExplateCaseEnvelope, ExplateCatalog, ExplateDocumentResult, ExplateFunctions, ExplateHtmlResult, ExplateModels, ExplateType, ExplateUseCase } from "@dev.hiconic/explate_explate-api-model";
import type { ExplateCaseSource } from "./api";
import { ArchiveCaseSource } from "./archiveSource";
import { decodeGmJson } from "./gmJson";

type Entry = { id: string; url: string; definition: string; size: number; revision?: string };
type Index = { formatVersion: 1; cases: Entry[] };

/** Public static case library. Definitions arrive with the index; archives load on demand. */
export class StaticCaseSource implements ExplateCaseSource {
  readonly kind = "archive";
  private readonly entries = new Map<string, Entry>();
  private readonly definitions: ExplateUseCase[];
  private readonly loaded = new Map<string, Promise<ArchiveCaseSource>>();

  private constructor(index: Index) {
    if (index.formatVersion !== 1 || !Array.isArray(index.cases)) throw new Error("Unsupported Explate case index");
    this.definitions = index.cases.map(entry => {
      if (!/^[a-z][a-z0-9-]*$/.test(entry.id) || entry.url !== `${entry.id}.zip` ||
          (entry.revision !== undefined && !/^[a-f0-9]{64}$/.test(entry.revision)) || this.entries.has(entry.id))
        throw new Error(`Invalid Explate case index entry: ${entry.id}`);
      this.entries.set(entry.id, entry);
      const definition = decodeGmJson<ExplateUseCase>(entry.definition);
      if (definition.useCaseId !== entry.id) throw new Error(`Case ID mismatch: ${entry.id}`);
      definition.documentPreviewAvailable = false;
      return definition;
    });
  }

  static async openIfPresent(): Promise<StaticCaseSource | undefined> {
    const response = await fetch(`./cases/index.json?v=${Date.now()}`, { cache: "no-store" });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`Explate case index: HTTP ${response.status}`);
    return new StaticCaseSource(await response.json() as Index);
  }

  archiveDownloadUrl(id: string): string | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    const url = new URL(`./cases/${id}.zip`, document.baseURI);
    url.searchParams.set("v", entry.revision ?? String(entry.size));
    return url.toString();
  }

  private async source(id: string): Promise<ArchiveCaseSource> {
    const entry = this.entries.get(id);
    if (!entry) throw new Error(`Unknown Explate case: ${id}`);
    let pending = this.loaded.get(id);
    if (!pending) {
      pending = (async () => {
        const response = await fetch(this.archiveDownloadUrl(id)!);
        if (!response.ok) throw new Error(`Explate case ${id}: HTTP ${response.status}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength !== entry.size) throw new Error(`Explate case ${id}: archive size mismatch`);
        if (entry.revision && crypto.subtle) {
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
          const actual = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
          if (actual !== entry.revision) throw new Error(`Explate case ${id}: archive digest mismatch`);
        }
        const source = ArchiveCaseSource.fromBytes(bytes);
        const catalog = await source.catalog();
        if (catalog.useCases?.length !== 1 || catalog.useCases[0].useCaseId !== id)
          throw new Error(`Explate case ${id}: archive identity mismatch`);
        return source;
      })();
      this.loaded.set(id, pending);
      pending.catch(() => this.loaded.delete(id));
    }
    return pending;
  }

  async catalog(): Promise<ExplateCatalog> {
    return { useCases: this.definitions, documents: [] } as ExplateCatalog;
  }
  async models(id: string): Promise<ExplateModels> { return (await this.source(id)).models(id); }
  async envelope(id: string): Promise<ExplateCaseEnvelope> { return (await this.source(id)).envelope(id); }
  async resource(id: string, key: string): Promise<Blob> { return (await this.source(id)).resource(id, key); }
  async type(id: string, signature: string): Promise<ExplateType> { return (await this.source(id)).type(id, signature); }
  async functions(id: string): Promise<ExplateFunctions> { return (await this.source(id)).functions(id); }
  async html(id: string, source: string, dialect: "classic" | "modern"): Promise<ExplateHtmlResult> {
    return (await this.source(id)).html(id, source, dialect);
  }
  async validate(id: string, source: string, dialect: "classic" | "modern"): Promise<boolean> {
    return (await this.source(id)).validate(id, source, dialect);
  }
  async document(): Promise<ExplateDocumentResult> {
    throw new Error("Word evaluation requires an Explate server");
  }
}
