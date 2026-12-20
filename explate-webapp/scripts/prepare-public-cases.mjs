import { readFile, writeFile } from "node:fs/promises";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const sourcePath = process.argv[2];
if (!sourcePath) {
  console.error("Usage: node scripts/prepare-public-cases.mjs <exported-cases.zip>");
  process.exit(2);
}
const source = unzipSync(new Uint8Array(await readFile(sourcePath)));
const manifest = JSON.parse(strFromU8(source["manifest.json"] ?? new Uint8Array()));
if (manifest.formatVersion !== 2 || !Array.isArray(manifest.caseIds)) throw new Error("Unsupported Explate source archive");
const selection = JSON.parse(await readFile("public-cases.json", "utf8")).caseIds;
if (!Array.isArray(selection) || !selection.length || new Set(selection).size !== selection.length)
  throw new Error("Invalid public-cases.json selection");
const entries = { "manifest.json": strToU8(JSON.stringify({ formatVersion: 2, caseIds: selection })) };
for (const id of selection) {
  if (!manifest.caseIds.includes(id)) throw new Error(`Selected case ${id} is missing from source archive`);
  for (const [name, data] of Object.entries(source)) {
    if (name.startsWith(`cases/${id}/`)) entries[name] = data;
  }
  if (!entries[`cases/${id}/definition.json`]) throw new Error(`Selected case ${id} has no definition`);
}
await writeFile("public-demo-cases.zip", zipSync(entries, { level: 6 }));
console.log(`Prepared public-demo-cases.zip with ${selection.length} cases`);
