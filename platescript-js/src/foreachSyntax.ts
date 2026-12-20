/** Read a template foreach header in linear time, including untrusted template input. */
export function parseForeachInstruction(source: string): { name: string; collection: string } | undefined {
  let cursor = 0;
  const skipSpace = () => { while (cursor < source.length && /\s/.test(source[cursor])) cursor++; };
  const word = () => {
    const start = cursor;
    if (!/[A-Za-z_]/.test(source[cursor] ?? "")) return "";
    cursor++;
    while (cursor < source.length && /[A-Za-z0-9_]/.test(source[cursor])) cursor++;
    return source.slice(start, cursor);
  };
  if (word() !== "foreach") return;
  skipSpace();
  if (source[cursor++] !== "(") return;
  skipSpace();
  const qualifier = word();
  if (qualifier !== "const" && qualifier !== "let") return;
  if (!/\s/.test(source[cursor] ?? "")) return;
  skipSpace();
  const name = word();
  if (!name || !/\s/.test(source[cursor] ?? "")) return;
  skipSpace();
  if (word() !== "of" || !/\s/.test(source[cursor] ?? "")) return;
  skipSpace();
  if (source.at(-1) !== ")") return;
  const collection = source.slice(cursor, -1).trim();
  return collection ? { name, collection } : undefined;
}
