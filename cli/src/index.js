#!/usr/bin/env node
// replayable-runner: run Replayable tests on this computer with the same engine the hosted runners
// use. Commands: worker | run <test id> | run --file | run-batch (and `agent`, which the
// desktop app drives). The command line, the help texts and the exit codes are in args.js;
// README.md is the guide for people.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { resolve, EXIT } from './args.js';

async function apiJson(apiUrl, token, method, p, body) {
  const res = await fetch(`${apiUrl}/api${p}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `${method} ${p} → ${res.status}`);
  return data;
}

async function cmdWorker(options) {
  const { runWorker } = await import('./worker.js');
  const { stopGently } = await import('./stopGently.js');
  const { stop, handBack } = stopGently();
  await runWorker({ ...options, name: options.name || os.hostname(), loop: { signal: stop.signal, handBackSignal: handBack.signal } });
}

// Offline execution of an exported file (no backend involved): its tests one after another,
// or the one `--test` names (exportedTest.js reads the file).
async function cmdRunFile({ file: filePath, headed, output: outputDir, test: wanted, set }) {
  const { testsInFile, chosenTests, stepsToRun, namesWithoutValue, jobOf } = await import('./exportedTest.js');
  let raw;
  try { raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')); }
  catch (err) { throw new Error(err.code === 'ENOENT' ? `There is no file ${filePath}.` : `${filePath} could not be read: it is not a JSON file.`); }
  const tests = testsInFile(raw);
  const chosen = chosenTests(tests, wanted).filter(t => t.actions.length);
  // Everything that can be said is said before a browser opens.
  const plans = [];
  for (const t of chosen) {
    let actions;
    try { actions = await stepsToRun(t, tests); } catch (err) { throw new Error(`“${t.title}” cannot run: ${err.message}`); }
    const missing = namesWithoutValue(actions, set);
    if (missing.length) { console.error(`Error: “${t.title}” uses ${missing.map(n => `{{${n}}}`).join(', ')}. Give ${missing.length === 1 ? 'its value' : 'their values'} with ${missing.map(n => `--set ${n}=…`).join(' ')}`); return EXIT.usage; }
    // With the test's own "Fail a step when the page…": the setting of the test being run counts for
    // all its steps, also those another test brought in.
    plans.push({ title: t.title, actions, failWhen: t.failWhen });
  }
  process.env.SCREENSHOTS_DIR = outputDir ? path.join(outputDir, 'screenshots') : path.join(os.tmpdir(), 'replayable-runner');
  if (headed) process.env.HEADLESS = 'false';
  const { executeJob } = await import('@replayable/runner/src/engine/testExecutor.js');
  const { summarizeRun, checksNothing, NOTHING_CHECKED } = await import('./summary.js');
  let exitCode = EXIT.ok;
  const written = [];
  for (const [i, plan] of plans.entries()) {
    const results = [];
    const reporter = {
      async stepResult(_runId, r) { results.push(r); console.log(`  ${r.status.padEnd(7)} step ${r.sequence}${r.errorMessage ? ' — ' + r.errorMessage : ''}`); },
      async runStatus(_runId, status) { console.log(`run ${status}`); },
    };
    console.log(`${i ? '\n' : ''}Running “${plan.title}”: ${plan.actions.length} ${plan.actions.length === 1 ? 'step' : 'steps'}${plans.length > 1 ? ` (${i + 1} of ${plans.length})` : ''}…`);
    await executeJob(jobOf(plan, set), { reporter }).catch(() => { /* the status and the steps say it */ });
    // Judged as the platform judges it: a step with a known fault that fails does not fail the run.
    const summary = summarizeRun(results, plan.actions.length, { actions: plan.actions });
    console.log('\n' + summary.lines.join('\n'));
    if (!summary.exitCode && checksNothing(plan.actions)) console.log(NOTHING_CHECKED);
    if (summary.exitCode) exitCode = summary.exitCode;
    written.push({ title: plan.title, results });
  }
  if (outputDir) {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(path.join(outputDir, 'results.json'), JSON.stringify(written.length === 1 ? written[0].results : written, null, 2));
  }
  return exitCode;
}

// One-shot: queue the session for local execution and run exactly that job here.
async function cmdRunSession({ sessionId, apiUrl, key, envName, evidence, headed }) {
  let environmentId;
  if (envName) {
    const { environments } = await apiJson(apiUrl, key, 'GET', '/environments');
    const env = environments.find(e => e.name === envName);
    if (!env) { console.error(`Error: environment "${envName}" not found`); return 1; }
    environmentId = env.id;
  }

  const { makeReporter, evidenceDir } = await import('./worker.js');
  const { summarizeRun, leaseRun, runsToTake, checksNothing, NOTHING_CHECKED } = await import('./summary.js');
  const dir = evidenceDir(); fs.mkdirSync(dir, { recursive: true });
  process.env.SCREENSHOTS_DIR = dir;
  if (headed) process.env.HEADLESS = 'false';
  const { executeJob } = await import('@replayable/runner/src/engine/testExecutor.js');
  const { createApi, startJobHeartbeat, looksFor, anySignal } = await import('@replayable/runner/src/worker.js');
  const { stopGently } = await import('./stopGently.js');
  const { stop } = stopGently({ exitCode: 130 });
  const api = createApi(apiUrl, key);
  // `retries`: this command takes the next try of its own run itself when the test asks
  // for a failed run to be tried again (the platform leaves a one-shot worker without it
  // alone: nobody would take the second try).
  const { worker } = await api.register({ name: `cli-${os.hostname()}`, kind: 'ci', hostname: os.hostname(), version: '1.0.0', capabilities: { oneShot: true, retries: true } });
  // The run is created only once this worker exists: an organization whose first worker is
  // this command (a fresh CI setup on a plan without hosted runs) would otherwise be told
  // "No worker is registered" before it had the chance to register one.
  const made = await apiJson(apiUrl, key, 'POST', `/sessions/${sessionId}/run`, { execution: 'local', triggeredBy: 'cli', ...(environmentId && { environmentId }) });
  // One test can be several runs: the helper it starts from first, and one run per row of its data.
  const runs = runsToTake(made);
  const one = (run) => takeRun({ run, api, worker, apiUrl, evidence, dir, makeReporter, summarizeRun, leaseRun, checksNothing, NOTHING_CHECKED, executeJob, startJobHeartbeat, looksFor, anySignal, stop });
  if (runs.length === 1) return one(runs[0]);
  let failed = 0;
  for (const [i, run] of runs.entries()) {
    console.log(`${i ? '\n' : ''}${i + 1} of ${runs.length}: ${run.name}`);
    const code = await one(run);
    if (stop.signal.aborted) {
      // Nobody is left to run the others here, and no other computer may take them later.
      for (const other of runs.slice(i + 1)) {
        const job = (await api.lease(worker.id, { runId: other.id }).catch(() => null))?.job;
        if (job) await api.forJob(job).complete(job.id, 'failed', STOPPED_HERE).catch(() => {});
      }
      return code;
    }
    if (code) failed++;
    // What starts from the helper cannot run when the helper did not pass: the platform skips it.
    if (code && run.helper) { console.error(`Error: “${run.name}” did not pass, and the test starts from it.`); return code; }
  }
  console.log(`\n${runs.length - failed} of ${runs.length} runs passed`);
  return failed ? EXIT.failed : EXIT.ok;
}

// Ctrl+C, or the pipeline was cancelled: the run ends as that, with this as its reason. It used to go back
// to the queue, and the next computer online ran it although nobody was waiting for it any more.
const STOPPED_HERE = 'it was stopped on the computer it ran on (Ctrl+C, or the pipeline was cancelled)';

// Takes exactly this run and runs it here; its exit code.
async function takeRun({ run, api, worker, apiUrl, evidence, dir, makeReporter, summarizeRun, leaseRun, checksNothing, NOTHING_CHECKED, executeJob, startJobHeartbeat, looksFor, anySignal, stop }) {
  console.log(`Run ${run.id} queued for local execution`);

  // Lease our own run and nothing else: other runs waiting for a local worker are not ours
  // to take (this used to lease whatever was oldest and mark it failed).
  let job = await leaseRun(api, worker.id, run.id);
  if (!job) { console.error('Error: the run was not picked up (is another worker taking it?)'); return 1; }

  let results = [];
  for (let attempt = 1; ; attempt++) {
    // Everything this job sends carries its attempt; a lost lease stops the engine.
    const jobApi = api.forJob(job);
    const reporter = makeReporter({ api: jobApi, jobId: job.id, evidence, servePort: 0, dir });
    results = [];
    // The platform's answer to "failed" says when the test asks for another try: the run
    // is in the queue again and this attempt is over.
    let retrying = false;
    const tee = {
      stepResult: async (rid, r) => { results.push(r); console.log(`  ${r.status.padEnd(7)} step ${r.sequence}${r.errorMessage ? ' — ' + r.errorMessage : ''}`); await reporter.stepResult(rid, r); },
      runStatus: async (rid, status, extra) => { const answer = await reporter.runStatus(rid, status, extra); if (status === 'failed' && answer && answer.retrying === true) retrying = true; return answer; },
      networkLog: reporter.networkLog,
      handover: reporter.handover,
    };
    const hb = startJobHeartbeat(jobApi, job);
    try {
      await jobApi.start(job.id);
      await executeJob({ ...job.payload, callbackUrl: apiUrl }, { reporter: tee, signal: anySignal([hb.signal, stop.signal]), looks: looksFor(jobApi, job) });
      if (!retrying) {
        if (hb.isStale()) throw Object.assign(new Error('lease lost'), { code: 'STALE_ATTEMPT' });
        await jobApi.complete(job.id, 'completed', null);
      }
    } catch (err) {
      if (stop.signal.aborted && !hb.isStale()) {
        const told = await jobApi.complete(job.id, 'failed', STOPPED_HERE).then(() => true, () => false);
        console.error(`Stopped before the test ended${told ? '' : ' (the platform could not be told: it notices within a few minutes)'}.`);
        return 130;
      }
      if (err.code === 'STALE_ATTEMPT' || hb.isStale()) {
        // Not ours any more: a person stopped the run, or another attempt holds the job now.
        console.error('Run ended by the platform: it was stopped in the dashboard, or this worker lost its lease on it (was the machine asleep or offline?), in which case it is queued again.');
        return 1;
      }
      await jobApi.complete(job.id, 'failed', err.message).catch(() => {});
      console.error(`Run failed: ${err.message}`);
      return 1;
    } finally { hb.stop(); }
    if (!retrying) break;
    console.log(`\nTry ${attempt} failed. The test asks for a failed run to be tried again: starting try ${attempt + 1} from the first step.\n`);
    job = await leaseRun(api, worker.id, run.id);
    if (!job) { console.error('Error: the next try was not picked up (is another worker taking it?)'); return 1; }
  }
  const expected = Array.isArray(job.payload?.actions) ? job.payload.actions.length : null;
  // The exit code is the platform's verdict of the run: it judges the same steps and results the same way.
  const summary = summarizeRun(results, expected, { actions: job.payload?.actions });
  console.log('\n' + summary.lines.join('\n'));
  if (!summary.exitCode && checksNothing(job.payload?.actions)) console.log(NOTHING_CHECKED);
  console.log(`Report: ${apiUrl.replace(/:500[01]$/, ':3000')}/runs/${run.id}/results`);
  return summary.exitCode;
}

async function main() {
  const asked = resolve(process.argv.slice(2), process.env);
  if (asked.kind === 'help') { console.log(asked.text); return asked.exitCode; }
  if (asked.kind === 'version') {
    console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return asked.exitCode;
  }
  // A wrong command line: say what is wrong first, then how the command is used, on stderr
  // so a pipeline's captured output is not mistaken for results.
  if (asked.kind === 'usage') { console.error(`Error: ${asked.message}\n\n${asked.text}`); return asked.exitCode; }

  const { command, options } = asked;
  if (command === 'worker') { await cmdWorker(options); return EXIT.ok; }
  // The AI agent, started and driven by the desktop app over stdin / stdout (agent.js).
  if (command === 'agent') { const { runAgentCommand } = await import('./agent.js'); return runAgentCommand(); }
  if (command === 'browsers-list' || command === 'browsers-install') {
    const { installedEngines, isEngineInstalled, downloadEngine } = await import('@replayable/runner/src/engine/localEngines.js');
    const { browserListLines, installBrowsers } = await import('./engines.js');
    if (command === 'browsers-list') {
      const installed = installedEngines();
      console.log(options.json ? JSON.stringify({ installed }) : browserListLines(installed).join('\n'));
      return EXIT.ok;
    }
    return installBrowsers(options.engines, { isInstalled: isEngineInstalled, download: downloadEngine });
  }
  // One test on this computer: a missing Firefox or WebKit is refused with this command's own way to get it.
  if (command === 'run-file' || command === 'run-session') process.env.QA_BROWSER_INSTALL_HINT = 'cli';
  if (command === 'run-file') return cmdRunFile(options);
  if (command === 'run-session') return cmdRunSession(options);
  if (command === 'run-batch') {
    const { runBatch, runBatchHere } = await import('./runBatch.js');
    const { timeoutMinutes, ...rest } = options;
    const opts = { ...rest, ...(timeoutMinutes ? { timeoutMs: timeoutMinutes * 60_000 } : {}) };
    // Its browsers outlive the signal: the tests in progress are handed back first (runBatchHere).
    if (opts.here) { process.env.QA_BROWSER_INSTALL_HINT = 'cli'; process.env.RUNNER_GRACEFUL_STOP = '1'; return runBatchHere(opts); }
    return runBatch(opts);
  }
  return EXIT.usage;
}

main().then(code => process.exit(code)).catch(err => { console.error(err.message); process.exit(EXIT.failed); });
