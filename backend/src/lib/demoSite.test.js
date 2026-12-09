// The practice shop (site/demo) is served by site/demo/serve.mjs, alone or inside the backend
// (app.js). This checks that every file its API answers with and every page it links to exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DEMO = join(ROOT, 'site', 'demo');
const { API } = await import(join(DEMO, 'serve.mjs'));

test('every file the shop\'s API answers with is there', () => {
  for (const [, , , body] of API) {
    if (body.startsWith('file:')) assert.ok(existsSync(join(ROOT, 'site', body.slice(5).replace('$1', '1'))), `${body} exists`);
  }
});

test('every link and script of the practice shop points at something that is there', () => {
  const pages = readdirSync(DEMO).filter(f => f.endsWith('.html'));
  assert.ok(pages.length >= 15);
  const names = new Set(pages.map(f => f.replace(/\.html$/, '')));
  const files = (dir) => new Set(readdirSync(join(DEMO, dir)));
  const sets = { files: files('files'), img: files('img') };
  for (const page of pages) {
    const html = readFileSync(join(DEMO, page), 'utf8');
    for (const [, href] of html.matchAll(/(?:href|src)="(\/demo[^"?#]*)/g)) {
      const rest = href.replace(/^\/demo\/?/, '');
      if (!rest) continue;
      const [dir, file] = rest.split('/');
      if (file && sets[dir]) assert.ok(sets[dir].has(file), `${page}: ${href}`);
      else if (!file) assert.ok(names.has(dir) || existsSync(join(DEMO, dir)) || dir === 'old-offers', `${page}: ${href}`);
    }
  }
});
