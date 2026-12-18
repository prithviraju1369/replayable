// A name as one word of a command people copy into a terminal or a pipeline. A plan or environment can be
// called anything, by anybody in the team: "$(…)" in a name must arrive as text, never run. Plain names keep
// double quotes, which every shell takes (Windows too); any other goes in single quotes, where a shell reads
// nothing but the quote itself.
export function shellWord(name: string): string {
  return /^[\p{L}\p{N} _.,:·()/+-]*$/u.test(name) ? `"${name}"` : `'${name.replace(/'/g, `'\\''`)}'`;
}
