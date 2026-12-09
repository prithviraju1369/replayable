import { Router } from 'express';
import * as reportService from '../services/reportService.js';
import * as sessionService from '../services/sessionService.js';
import * as exportService from '../services/exportService.js';
import * as audit from '../services/auditService.js';

const router = Router();

router.post('/runs/:runId/report', async (req, res) => {
  try {
    const report = await reportService.generateReport(req.params.runId);
    res.status(201).json({ ok: true, report });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/runs/:runId/report', async (req, res) => {
  try {
    // Check if run is completed — only serve cached report for completed runs
    const run = await reportService.getRunStatus(req.params.runId);
    let report = await reportService.getReportByRun(req.params.runId);

    if (report && run?.status !== 'completed' && run?.status !== 'failed') {
      // Run still in progress — delete stale report and regenerate
      await reportService.deleteReport(req.params.runId);
      report = null;
    }

    if (!report) {
      report = await reportService.generateReport(req.params.runId);
    }
    res.json({ ok: true, report });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/sessions/:sessionId/export', async (req, res) => {
  try {
    const { format } = req.query;
    const actions = await sessionService.getActionsBySession(req.params.sessionId);
    await audit.record(req, { action: 'data.exported', target: { type: 'test', id: req.params.sessionId, name: await audit.nameOf('test', req.params.sessionId) }, details: { tests: 1, format: format === 'excel' ? 'excel' : 'json' } });

    if (format === 'excel') {
      const buffer = exportService.actionsToExcelBuffer(actions);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=session.xlsx');
      res.send(buffer);
    } else {
      const json = exportService.actionsToJson(actions);
      res.json({ ok: true, actions: json });
    }
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
