import { Router } from 'express';
import * as svc from '../services/datasetService.js';
import * as audit from '../services/auditService.js';

const router = Router();

function send(res, err) {
  const status = err.status || 500;
  res.status(status).json({ ok: false, ...(err.code && status !== 500 ? { code: err.code } : {}), ...(err.suggestion ? { suggestion: err.suggestion } : {}), ...(err.existing != null ? { existing: err.existing } : {}), error: err.message });
}

// Each dataset carries `columns` ([{ name, secret }]), `row_count`, and how many tests and
// runs were made from its rows (`test_count`, `run_count`, for the delete confirmation).
router.get('/', async (req, res) => {
  try {
    const datasets = await svc.getDatasets(req.orgId);
    res.json({ ok: true, datasets });
  } catch (err) { send(res, err); }
});

router.post('/', async (req, res) => {
  const { name, columns } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ ok: false, error: 'name required' });
  try {
    const dataset = await svc.createDataset(String(name).trim(), req.orgId, columns);
    res.status(201).json({ ok: true, dataset });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ ok: false, error: 'Dataset name already exists' });
    send(res, err);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const dataset = await svc.getDataset(req.params.id);
    if (!dataset) return res.status(404).json({ ok: false, error: 'Dataset not found' });
    res.json({ ok: true, dataset });
  } catch (err) { send(res, err); }
});

router.delete('/:id', async (req, res) => {
  try {
    const [name, rows] = await Promise.all([audit.nameOf('dataset', req.params.id), audit.countOf('SELECT COUNT(*)::int AS n FROM dataset_rows WHERE dataset_id = $1', [req.params.id])]);
    await svc.deleteDataset(req.params.id);
    if (name != null) await audit.record(req, { action: 'dataset.deleted', target: { type: 'dataset', id: req.params.id, name }, details: { rows } });
    res.json({ ok: true });
  } catch (err) { send(res, err); }
});

// Replace the column list: { columns: [{ name, secret }] }. Column names are variable names.
// A removed column's values are deleted; a secret column cannot become readable again.
router.put('/:id/columns', async (req, res) => {
  try {
    const columns = await svc.setColumns(req.params.id, req.body?.columns);
    res.json({ ok: true, columns });
  } catch (err) { send(res, err); }
});

// Rows: { id, identifier, values: { NAME: value }, secret_set: [NAME], test_count, run_count }.
// Secret values are never returned, only which secret columns hold one.
router.get('/:id/rows', async (req, res) => {
  try {
    const dataset = await svc.getDataset(req.params.id);
    const rows = await svc.getDatasetRows(req.params.id);
    res.json({ ok: true, rows, columns: dataset?.columns || [] });
  } catch (err) { send(res, err); }
});

// Add a row, or change the row with this identifier: { identifier, values: { NAME: value } }
// (the older { identifier, username, password } is still accepted).
router.post('/:id/rows', async (req, res) => {
  try {
    const row = await svc.upsertDatasetRow(req.params.id, req.body || {});
    res.status(201).json({ ok: true, row });
  } catch (err) { send(res, err); }
});

// Edit one row: { identifier?, values? }. A column left out keeps its value.
router.patch('/:id/rows/:rowId', async (req, res) => {
  try {
    const row = await svc.updateDatasetRow(req.params.id, req.params.rowId, req.body || {});
    res.json({ ok: true, row });
  } catch (err) { send(res, err); }
});

// Bulk import: { csv, hasHeader? } (CSV text, pasted or read from a file by the page), or
// the older { rows: [{ identifier, username, password }] }. Values are stored as written.
router.post('/:id/rows/import', async (req, res) => {
  try {
    const body = req.body || {};
    if (Array.isArray(body.rows)) {
      if (body.rows.length === 0) return res.status(400).json({ ok: false, error: 'No rows to import' });
      const written = await svc.bulkUpsertRows(req.params.id, body.rows);
      const rows = [...new Map(written.map(r => [r.id, r])).values()];
      return res.json({ ok: true, imported: rows.length, repeated: written.length - rows.length, rows, skipped: 0, addedColumns: [] });
    }
    if (typeof body.csv !== 'string') return res.status(400).json({ ok: false, error: 'Provide rows array or csv string' });
    const result = await svc.importCsv(req.params.id, body.csv, { hasHeader: typeof body.hasHeader === 'boolean' ? body.hasHeader : undefined });
    res.json({ ok: true, imported: result.rows.length, ...result });
  } catch (err) { send(res, err); }
});

router.delete('/:id/rows/:rowId', async (req, res) => {
  try {
    await svc.deleteDatasetRow(req.params.rowId, req.params.id);
    res.json({ ok: true });
  } catch (err) { send(res, err); }
});

// Separate copies of a test, one per row (not offered on the Datasets page any more: the
// test page has it as "Make a separate copy of this test for each row"; kept for callers
// of the API). To run ONE test against every row: POST /sessions/:id/run-dataset.
// Copies of this test for this dataset that already exist are not doubled silently: 409
// COPIES_EXIST with `existing` (how many), unless the body says `allowDuplicates: true`.
router.post('/:id/generate', async (req, res) => {
  const { templateSessionId, targetProjectId } = req.body || {};
  if (!templateSessionId) return res.status(400).json({ ok: false, error: 'templateSessionId required' });
  try {
    const sessions = await svc.generateSessionsFromDataset(templateSessionId, req.params.id, targetProjectId, undefined, {}, { allowDuplicates: req.body.allowDuplicates === true });
    res.json({ ok: true, sessions, count: sessions.length });
  } catch (err) { send(res, err); }
});

// The dataset as a CSV file the import reads back. Secret columns are exported empty:
// `X-Secret-Columns` names them so the page can say so. Never a secret value.
router.get('/:id/export.csv', async (req, res) => {
  try {
    const out = await svc.exportCsv(req.params.id);
    const file = `${String(out.name).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'dataset'}.csv`;
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'no-store',
      'X-Secret-Columns': out.secretColumns.join(','),
      'Access-Control-Expose-Headers': 'X-Secret-Columns',
    });
    res.send(out.csv);
  } catch (err) { send(res, err); }
});

export default router;
