import { test } from 'node:test';
import assert from 'node:assert/strict';
import './safePattern.js';
import { parseDownloadSpec, downloadTimeoutOf, showBytes, looksLikeTextFile, textOfBytes, downloadRuleWords, downloadWords, evaluateDownloadRules, downloadFailureMessage,
  noDownloadMessage, downloadFailedMessage, downloadNotCheckedMessage } from './downloadCheck.js';

const enc = (s) => new TextEncoder().encode(s);

test('the spec: no rules is "a file is downloaded"; a rule this version does not know fails, never passes', () => {
  assert.deepEqual(parseDownloadSpec('').rules, []);
  assert.deepEqual(parseDownloadSpec(null).rules, []);
  assert.deepEqual(parseDownloadSpec('{"fileName":"a.csv"}').rules, []);
  assert.equal(parseDownloadSpec({ rules: [{ kind: 'name', op: 'equals', value: 'a.csv' }, { kind: 'size', op: 'notEmpty' }, { kind: 'size', op: 'atLeast', bytes: 10 }, { kind: 'text', op: 'matches', value: '^id,' }] }).rules.length, 4);
  for (const bad of [{ kind: 'rows', op: 'gt', value: 3 }, { kind: 'name', op: 'gt', value: 'x' }, { kind: 'name', op: 'equals', value: ' ' }, { kind: 'size', op: 'atLeast', bytes: 0 }, { kind: 'text', op: 'equals', value: 'x' }, null]) {
    assert.throws(() => parseDownloadSpec({ rules: [bad] }), /a rule this version cannot check/, JSON.stringify(bad));
  }
  assert.throws(() => parseDownloadSpec('{not json'), /its value is not valid JSON/);
  assert.deepEqual([downloadTimeoutOf({}), downloadTimeoutOf({ timeoutMs: 30000 }), downloadTimeoutOf({ timeoutMs: 5 })], [15000, 30000, 15000]);
});

test('words', () => {
  assert.equal(downloadWords({ rules: [] }), 'a file is downloaded');
  const spec = { rules: [{ kind: 'name', op: 'matches', value: '^orders-\\d{4}\\.csv$' }, { kind: 'size', op: 'notEmpty' }, { kind: 'text', op: 'contains', value: 'Order,Total' }] };
  assert.equal(downloadWords(spec), 'a file is downloaded: its name matches the pattern ^orders-\\d{4}\\.csv$ and 2 more');
  assert.equal(downloadWords(spec, { all: true }), 'a file is downloaded: its name matches the pattern ^orders-\\d{4}\\.csv$, it is not empty, and its text contains “Order,Total”');
  assert.equal(downloadRuleWords({ kind: 'size', op: 'atLeast', bytes: 2048 }), 'it is at least 2 KB');
  assert.deepEqual([showBytes(0), showBytes(1), showBytes(900), showBytes(1536), showBytes(5 * 1024 * 1024)], ['0 bytes', '1 byte', '900 bytes', '1.5 KB', '5 MB']);
});

test('which files read as text', () => {
  assert.deepEqual([looksLikeTextFile('a.CSV'), looksLikeTextFile('report.pdf'), looksLikeTextFile('export')], [true, false, null]);
  assert.equal(textOfBytes(enc('﻿id,total\n1,40'), 'orders.csv'), 'id,total\n1,40', 'a byte order mark is not part of the text');
  assert.equal(textOfBytes(enc('%PDF-1.7 …'), 'invoice.pdf'), null);
  assert.equal(textOfBytes(new Uint8Array([80, 75, 3, 4, 0, 0, 8]), 'export'), null, 'a zero byte: not text');
  assert.equal(textOfBytes(new Uint8Array([0xff, 0xfe, 0xfd]), 'export'), null, 'not UTF-8 and not known by its name');
  assert.equal(textOfBytes(enc('plain words'), 'export'), 'plain words');
});

test('the rules against a file', () => {
  const spec = parseDownloadSpec({ rules: [{ kind: 'name', op: 'equals', value: 'orders.csv' }, { kind: 'size', op: 'notEmpty' }, { kind: 'text', op: 'contains', value: 'order,total' }, { kind: 'text', op: 'matches', value: '^\\d+,\\d+\\.\\d\\d$' }] });
  const good = { fileName: 'orders.csv', size: 22, text: 'Order,Total\n1023,40.00\n' };
  assert.deepEqual(evaluateDownloadRules(spec, good).map(r => r.passed), [true, true, true, false], 'a pattern without the m flag does not match one line of several');
  const multi = parseDownloadSpec({ rules: [{ kind: 'text', op: 'matches', value: '/^\\d+,\\d+\\.\\d\\d$/m' }] });
  assert.equal(evaluateDownloadRules(multi, good)[0].passed, true);
  const bad = { fileName: 'Orders.csv', size: 0, text: '' };
  const results = evaluateDownloadRules(spec, bad);
  assert.deepEqual(results.map(r => r.passed), [false, false, false, false]);
  assert.equal(downloadFailureMessage(bad, results.slice(0, 3)), 'The downloaded file “Orders.csv”: its name should be “orders.csv” (it is “Orders.csv”); it should not be empty (it is empty); its text should contain “order,total” (it begins “”)');
  const pdf = evaluateDownloadRules(parseDownloadSpec({ rules: [{ kind: 'text', op: 'contains', value: 'Invoice' }, { kind: 'size', op: 'atLeast', bytes: 5000 }] }), { fileName: 'invoice.pdf', size: 1200, text: null });
  assert.equal(downloadFailureMessage({ fileName: 'invoice.pdf' }, pdf), 'The downloaded file “invoice.pdf”: its text should contain “Invoice” (the file is not text (a PDF, an image or another kind that cannot be read as text)); it should be at least 4.9 KB (it is 1.2 KB)');
  assert.equal(downloadFailureMessage(good, evaluateDownloadRules(spec, good).slice(0, 3)), '');
});

test('a rule of a step that came from code compares with its capitals; every other one does not', () => {
  const file = { fileName: 'Orders-2026.csv', size: 22, text: 'Order,Total\n1023,40.00\n' };
  const judged = (kind, op, value, more) => evaluateDownloadRules(parseDownloadSpec({ rules: [{ kind, op, value, ...more }] }), file)[0].passed;
  for (const [kind, op, value, plain, cased] of [['name', 'contains', 'orders', true, false], ['name', 'contains', 'Orders', true, true], ['text', 'contains', 'order,total', true, false], ['text', 'contains', 'Order,Total', true, true], ['text', 'notContains', 'TOTAL', false, true], ['text', 'notContains', 'Total', false, false]]) {
    assert.deepEqual([judged(kind, op, value), judged(kind, op, value, { matchCase: false }), judged(kind, op, value, { matchCase: true })], [plain, plain, cased], `${kind} ${op} ${value}`);
  }
});

test('an engine that cannot read the file says what it did not check, and never passes it silently', () => {
  const spec = parseDownloadSpec({ rules: [{ kind: 'name', op: 'contains', value: 'orders' }, { kind: 'size', op: 'notEmpty' }, { kind: 'text', op: 'contains', value: 'Total' }] });
  const results = evaluateDownloadRules(spec, { fileName: 'orders.csv' });
  assert.deepEqual(results.map(r => [r.passed, !!r.notChecked]), [[true, false], [true, true], [true, true]]);
  assert.equal(downloadNotCheckedMessage(results), 'A download started, but its size and its content could not be checked in a run in your own browser: it is checked in the cloud, on a computer and from the command line');
  assert.equal(downloadNotCheckedMessage(evaluateDownloadRules(spec, { fileName: 'orders.csv', size: 5, text: 'Total' })), '');
});

test('no download, and a download that did not finish', () => {
  assert.equal(noDownloadMessage(15000), 'No file was downloaded within 15 s of the previous step');
  assert.equal(downloadFailedMessage({ fileName: 'big.zip', failure: 'net::ERR_CONNECTION_RESET' }), 'The download of “big.zip” did not finish: net::ERR_CONNECTION_RESET');
});
