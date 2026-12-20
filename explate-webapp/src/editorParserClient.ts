import type { Expression } from "@dev.hiconic/platescript";

export type ParsedRange = { from: number; to: number; expression: Expression;
  instructionName?: { from: number; to: number } };

export class EditorParserClient {
  private worker?: Worker;
  private nextId = 0;
  private pending = new Map<number, (result: { parsed?: ParsedRange[]; expression?: Expression }) => void>();

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL("./editorParser.worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = event => {
        const callback = this.pending.get(event.data.id);
        this.pending.delete(event.data.id);
        callback?.(event.data);
      };
      this.worker.onerror = () => this.dispose();
    }
    return this.worker;
  }

  private request(kind: "links" | "completion", source: string, offset?: number): Promise<{ parsed?: ParsedRange[]; expression?: Expression }> {
    const id = ++this.nextId;
    return new Promise(resolve => {
      this.pending.set(id, resolve);
      this.getWorker().postMessage({ id, kind, source, offset });
    });
  }

  links(source: string): Promise<ParsedRange[]> {
    return this.request("links", source).then(result => result.parsed ?? []);
  }

  completion(source: string, offset: number): Promise<Expression | undefined> {
    return this.request("completion", source, offset).then(result => result.expression);
  }

  cancel(): void {
    this.worker?.postMessage({ id: 0, kind: "cancel", source: "" });
    for (const resolve of this.pending.values()) resolve({});
    this.pending.clear();
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = undefined;
    for (const resolve of this.pending.values()) resolve({});
    this.pending.clear();
  }
}
