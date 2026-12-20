import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const sourcePath = process.argv[2] ?? "public-demo-cases.zip";
const outputPath = path.resolve(process.argv[3] ?? "dist/static-site");

const archive = unzipSync(new Uint8Array(await readFile(sourcePath)));
const manifest = JSON.parse(strFromU8(archive["manifest.json"] ?? new Uint8Array()));
if (manifest.formatVersion !== 2 || !Array.isArray(manifest.caseIds) || !manifest.caseIds.length)
  throw new Error("Expected a non-empty Explate archive (format version 2)");
const publicCases = JSON.parse(await readFile("public-cases.json", "utf8"));
if (!Array.isArray(publicCases.caseIds) || !publicCases.caseIds.length ||
    new Set(publicCases.caseIds).size !== publicCases.caseIds.length)
  throw new Error("public-cases.json must contain a non-empty, unique caseIds list");
for (const id of publicCases.caseIds) {
  if (!manifest.caseIds.includes(id)) throw new Error(`Public case ${id} is missing from the source archive`);
}

await mkdir(outputPath, { recursive: true });
await rm(path.join(outputPath, "cases"), { recursive: true, force: true });
await rm(path.join(outputPath, "assets"), { recursive: true, force: true });
await cp("build/web", outputPath, { recursive: true, force: true });
await mkdir(path.join(outputPath, "cases"), { recursive: true });
const index = { formatVersion: 1, cases: [] };
for (const id of publicCases.caseIds) {
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`Invalid case ID: ${id}`);
  const prefix = `cases/${id}/`;
  const entries = { "manifest.json": strToU8(JSON.stringify({ formatVersion: 2, caseIds: [id] })) };
  for (const [name, bytes] of Object.entries(archive)) {
    if (name.startsWith(prefix)) entries[name] = bytes;
  }
  const definition = archive[`${prefix}definition.json`];
  if (!definition) throw new Error(`Missing definition for case ${id}`);
  if (JSON.parse(strFromU8(definition)).useCaseId !== id) throw new Error(`Case ID mismatch: ${id}`);
  const bytes = zipSync(entries, { level: 6 });
  await writeFile(path.join(outputPath, "cases", `${id}.zip`), bytes);
  index.cases.push({ id, url: `${id}.zip`, definition: strFromU8(definition), size: bytes.byteLength,
    revision: createHash("sha256").update(bytes).digest("hex") });
}
await writeFile(path.join(outputPath, "cases", "index.json"), JSON.stringify(index));
await writeFile(path.join(outputPath, ".nojekyll"), "");
console.log(`Static Explate site: ${outputPath} (${index.cases.length} cases)`);
