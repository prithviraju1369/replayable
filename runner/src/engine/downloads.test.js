// A file the page makes the browser download, in a real browser through the whole run
// loop: by a server's answer, by a link with `download`, and by a file the page builds
// itself; what the step's rules say about it; and no download at all.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-downloads-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');

const CSV = 'Order,Total\n1023,40.00\n1024,12.50\n';
const PAGE = `<!doctype html><title>Orders</title><h1>Orders</h1>
<a id="export" href="/export.csv">Export</a>
<a id="named" href="/files/report" download="report-2026.txt">Report</a>
<button id="built">Build a file</button>
<a id="pdf" href="/invoice.pdf">Invoice</a>
<a id="empty" href="/empty.csv">Empty</a>
<button id="nothing">Nothing</button>
<script>
  document.getElementById('built').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['id;name\\n7;Linen shirt\\n'], { type: 'text/csv' }));
    a.download = 'made-in-the-page.csv';
    a.click();            // never added to the page
  });
</script>`;
let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/export.csv') { res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="orders-2026-11.csv"' }); res.end(CSV); return; }
    if (req.url === '/files/report') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('Quarterly report\nAll good.'); return; }
    if (req.url === '/invoice.pdf') { res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="invoice-1023.pdf"' }); res.end(Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(3000, 1)])); return; }
    if (req.url === '/empty.csv') { res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="empty.csv"' }); res.end(''); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

const click = (sel) => ({ action_type: 'click', locator_value_1: sel });
const download = (rules = [], extra = {}) => ({ action_type: 'download', value: JSON.stringify({ rules, timeoutMs: 3000, ...extra }) });
async function run(steps) {
  const actions = [{ action_type: 'navigate', url: `${base}/` }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `dl-${Math.random().toString(36).slice(2)}`, actions, variables: {} }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} },
  });
  return { out, results, byStep: (n) => results.find(r => r.sequence === n), failures: results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}

test('three ways a page downloads a file, each judged by its rules', async () => {
  const { failures, byStep } = await run([
    click('#export'),
    download([{ kind: 'name', op: 'matches', value: '^orders-\\d{4}-\\d{2}\\.csv$' }, { kind: 'size', op: 'notEmpty' }, { kind: 'text', op: 'contains', value: 'order,total' }, { kind: 'text', op: 'matches', value: '/^1024,12\\.50$/m' }]),
    click('#named'),
    download([{ kind: 'name', op: 'equals', value: 'report-2026.txt' }, { kind: 'text', op: 'contains', value: 'All good' }]),
    click('#built'),
    download([{ kind: 'name', op: 'equals', value: 'made-in-the-page.csv' }, { kind: 'text', op: 'contains', value: 'Linen shirt' }, { kind: 'text', op: 'notContains', value: 'error' }]),
    click('#pdf'),
    download([{ kind: 'name', op: 'contains', value: 'invoice' }, { kind: 'size', op: 'atLeast', bytes: 3000 }]),
  ]);
  assert.deepEqual(failures, []);
  assert.deepEqual([byStep(3).visualComparison.kind, byStep(3).visualComparison.fileName, byStep(3).visualComparison.size, byStep(3).visualComparison.isText], ['download', 'orders-2026-11.csv', CSV.length, true]);
  assert.deepEqual([byStep(9).visualComparison.fileName, byStep(9).visualComparison.isText], ['invoice-1023.pdf', false]);
});

test('what is wrong with the file is said in words; a step without a download says so', async () => {
  const { out, byStep } = await run([
    click('#export'),
    download([{ kind: 'name', op: 'equals', value: 'orders.csv' }, { kind: 'text', op: 'contains', value: 'Refunded' }]),
    click('#empty'),
    download([{ kind: 'size', op: 'notEmpty' }]),
    click('#pdf'),
    download([{ kind: 'text', op: 'contains', value: 'Invoice' }]),
    click('#nothing'),
    download([], { timeoutMs: 1500 }),
  ]);
  assert.equal(out.failed, true);
  assert.equal(byStep(3).errorMessage, 'The downloaded file “orders-2026-11.csv”: its name should be “orders.csv” (it is “orders-2026-11.csv”); its text should contain “Refunded” (it begins “Order,Total 1023,40.00 1024,12.50”)');
  assert.equal(byStep(5).errorMessage, 'The downloaded file “empty.csv”: it should not be empty (it is empty)');
  assert.equal(byStep(7).errorMessage, 'The downloaded file “invoice-1023.pdf”: its text should contain “Invoice” (the file is not text (a PDF, an image or another kind that cannot be read as text))');
  assert.equal(byStep(9).errorMessage, 'No file was downloaded within 2 s of the previous step');
  assert.equal(byStep(3).visualComparison.results.length, 2);
});

test('each download step takes the next file, in the order they started', async () => {
  const { failures } = await run([
    click('#export'), click('#named'),
    download([{ kind: 'name', op: 'contains', value: 'orders' }]),
    download([{ kind: 'name', op: 'contains', value: 'report' }]),
  ]);
  assert.deepEqual(failures, []);
});
