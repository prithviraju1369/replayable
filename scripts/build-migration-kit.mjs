#!/usr/bin/env node
// Builds what a person gives their coding agent to bring tests over from code (the page
// "Bring tests from code"): frontend/public/migrate/
//   REPLAYABLE-MIGRATION.md   the instructions (scripts/migration-kit/REPLAYABLE-MIGRATION.md as it is)
//   REFERENCE.md              the words of the file, to look things up in
//   frameworks/*.md           how each framework is said in them: an agent reads its own
//   check.mjs                 the checker, made from the platform's own reading of the file
//                             (backend/src/lib/codeImport/format, lines, strength, account, and the
//                             live checker's account it runs beside its own: live/) and a command line
//   replayable-migration-kit.zip   all of them, in one folder
//
//   node scripts/build-migration-kit.mjs            write them
//   node scripts/build-migration-kit.mjs --check    exit 1 when they are not what they would be now
// (backend/src/lib/codeImport/kit.test.js fails when they are stale, or when the instructions
// do not name something the format has.)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
export const OUT = path.join(ROOT, 'frontend/public/migrate');
export const FOLDER = 'replayable-migration';

// The modules import only each other, so they become one file: each in a scope of its own that
// gives out what it exported, in the order in which they need each other.
const exportsOf = (body) => [...body.matchAll(/^export (?:const|let|(?:async )?function) (\w+)/gm)].map(m => m[1]);
const asPart = (text) => {
  const body = text.replace(/^import .* from '\.{1,2}\/[\w./]+';\n/gm, '').replace(/^export \{.*\} from '\.{1,2}\/[\w./]+';\n/gm, '');
  const names = exportsOf(body);
  return `const { ${names.join(', ')} } = (() => {\n${body.replace(/^export (const|function|async function|let) /gm, '$1 ')}\nreturn { ${names.join(', ')} };\n})();`;
};
export const MODULES = ['format', 'lines', 'strength', 'account'];
// The live checker's modules (frozen, backend/src/lib/codeImport/live/): in a scope of their own, so
// that their names do not meet the new ones; what live/account gives out is `live` (account.js
// imports it so: import * as live from './live/account.js'). They use format as it is.
export const LIVE = ['live/lines', 'live/strength', 'live/account'];
const liveScope = () => {
  const own = LIVE.map(m => read(`backend/src/lib/codeImport/${m}.js`));
  return `const live = (() => {\n${own.map(asPart).join('\n\n')}\nreturn { ${exportsOf(own[own.length - 1]).join(', ')} };\n})();`;
};
export function checker() {
  const cli = read('scripts/migration-kit/check-cli.js');
  const imports = cli.match(/^import .*$/gm).join('\n');
  const body = cli.replace(/^import .*\n/gm, '');
  return [`#!/usr/bin/env node
// Replayable: checks a migration file an agent wrote (replayable-migration.json) against the
// code beside it. It reads files on this computer, writes its count into that file and a page
// to look at beside it, and sends nothing anywhere. Made by scripts/build-migration-kit.mjs: do not edit.`,
  imports, ...MODULES.flatMap(m => [...(m === 'account' ? [liveScope()] : []), asPart(read(`backend/src/lib/codeImport/${m}.js`))]), body].join('\n\n');
}

// A zip whose bytes depend on nothing but its contents (no dates), so that it can be compared.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const data = Buffer.from(text, 'utf8'), packed = zlib.deflateRawSync(data, { level: 9 }), file = Buffer.from(name, 'utf8');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8); head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12);
    head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(file.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x0314, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc32(data), 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(file.length, 28); c.writeUInt32LE((0o100644 << 16) >>> 0, 38); c.writeUInt32LE(offset, 42);
    parts.push(head, file, packed); central.push(c, file);
    offset += head.length + file.length + packed.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

export function files() {
  const folder = 'scripts/migration-kit/frameworks';
  const own = Object.fromEntries(['REPLAYABLE-MIGRATION.md', 'REFERENCE.md'].map(n => [n, read(`scripts/migration-kit/${n}`)]));
  for (const n of fs.readdirSync(path.join(ROOT, folder)).filter(x => x.endsWith('.md')).sort()) own[`frameworks/${n}`] = read(`${folder}/${n}`);
  own['check.mjs'] = checker();
  return { ...own, 'replayable-migration-kit.zip': zip(Object.entries(own).map(([n, text]) => [`${FOLDER}/${n}`, text])) };
}
export function stale() {
  // The archive is compared by what is in it: how tightly it was packed differs between machines.
  return Object.entries(files()).filter(([name, want]) => {
    const p = path.join(OUT, name);
    if (!fs.existsSync(p)) return true;
    return name.endsWith('.zip') ? !sameZip(fs.readFileSync(p), want) : fs.readFileSync(p, 'utf8') !== want;
  }).map(([name]) => name);
}
// name → crc of every entry, from the central directory.
function contents(buf) {
  const out = {};
  for (let i = 0; i + 46 <= buf.length; i++) if (buf.readUInt32LE(i) === 0x02014b50) { const n = buf.readUInt16LE(i + 28); out[buf.toString('utf8', i + 46, i + 46 + n)] = buf.readUInt32LE(i + 16); i += 45 + n; }
  return out;
}
const sameZip = (a, b) => JSON.stringify(contents(a)) === JSON.stringify(contents(b));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) { const s = stale(); if (s.length) { console.error(`stale: ${s.join(', ')}: run node scripts/build-migration-kit.mjs`); process.exit(1); } console.log('the migration kit is up to date'); }
  else {
    fs.mkdirSync(OUT, { recursive: true });
    for (const [name, data] of Object.entries(files())) { fs.mkdirSync(path.dirname(path.join(OUT, name)), { recursive: true }); fs.writeFileSync(path.join(OUT, name), data); console.log(`wrote frontend/public/migrate/${name} (${Buffer.byteLength(data)} bytes)`); }
  }
}
