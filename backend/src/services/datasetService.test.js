import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, csvToRows, looksLikeHeader, cleanColumns, columnsOf, applyRowValues, presentRow, rowVariables, DEFAULT_COLUMNS } from './datasetService.js';

const enc = (v) => `enc(${v})`;
const dec = (v) => v.replace(/^enc\((.*)\)$/s, '$1');

test('parseCsv: quotes are parsed properly and no value is trimmed or altered', () => {
  const text = 'a, b ,"c,d","say ""hi""","line1\nline2"\r\n  lead,trail  ,,"",x\n\n"only"';
  assert.deepEqual(parseCsv(text), [
    ['a', ' b ', 'c,d', 'say "hi"', 'line1\nline2'],
    ['  lead', 'trail  ', '', '', 'x'],
    ['only'],
  ]);
  assert.deepEqual(parseCsv('﻿id,name\r\n1,Ann\r\n'), [['id', 'name'], ['1', 'Ann']], 'a byte order mark and CRLF');
  assert.deepEqual(parseCsv('id\tname\n1\tAnn, Jr'), [['id', 'name'], ['1', 'Ann, Jr']], 'pasted from a spreadsheet: tabs');
  assert.deepEqual(parseCsv('ab"c,d'), [['ab"c', 'd']], 'a quote inside an unquoted value is kept');
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('\n\n'), []);
  assert.throws(() => parseCsv('a,"never closed'), (e) => e.code === 'CSV_UNCLOSED_QUOTE' && e.status === 400);
});

test('csvToRows: without a header the cells go to the dataset\'s columns in order (the old three-column format still works)', () => {
  const out = csvToRows('GOLD-MEMBER,ada@example.com, p w \nNEW-MEMBER,grace@example.com', DEFAULT_COLUMNS);
  assert.equal(out.header, null);
  assert.deepEqual(out.rows, [
    { identifier: 'GOLD-MEMBER', values: { USERNAME: 'ada@example.com', PASSWORD: ' p w ' } },
    { identifier: 'NEW-MEMBER', values: { USERNAME: 'grace@example.com' } },
  ]);
  assert.deepEqual(out.newColumns, []);
  assert.throws(() => csvToRows('a,b,c,d', DEFAULT_COLUMNS), (e) => e.code === 'CSV_TOO_MANY_VALUES');
});

test('csvToRows: a header names the columns; new names become columns (secret when the name looks like one); rows without an identifier are counted', () => {
  const out = csvToRows('Identifier,email,card number,Plan\nGOLD,ada@example.com,4111 1111,"Gold, yearly"\n,nobody@example.com,1,x\nNEW,,,', DEFAULT_COLUMNS);
  assert.deepEqual(out.header, ['IDENTIFIER', 'USERNAME', 'CARD_NUMBER', 'PLAN']);
  assert.deepEqual(out.newColumns, [{ name: 'CARD_NUMBER', secret: true }, { name: 'PLAN', secret: false }]);
  assert.deepEqual(out.rows, [
    { identifier: 'GOLD', values: { USERNAME: 'ada@example.com', CARD_NUMBER: '4111 1111', PLAN: 'Gold, yearly' } },
    { identifier: 'NEW', values: { USERNAME: '', CARD_NUMBER: '', PLAN: '' } },
  ]);
  assert.equal(out.skipped, 1);
  // "email" stays its own column when the dataset has one.
  const own = csvToRows('id,email\n1,a@b.c', [{ name: 'IDENTIFIER', secret: false }, { name: 'EMAIL', secret: false }]);
  assert.deepEqual(own.rows, [{ identifier: '1', values: { EMAIL: 'a@b.c' } }]);
  assert.throws(() => csvToRows('username,password\nu,p', DEFAULT_COLUMNS, { hasHeader: true }), (e) => e.code === 'CSV_NO_IDENTIFIER');
  assert.throws(() => csvToRows('id,plan,Plan\n1,a,b', DEFAULT_COLUMNS), (e) => e.code === 'DUPLICATE_COLUMN');
  assert.throws(() => csvToRows('id,,x\n1,a,b', DEFAULT_COLUMNS), (e) => e.code === 'CSV_HEADER_EMPTY');
  // The caller can say there is no header even when the first row looks like one.
  assert.deepEqual(csvToRows('id,u,p', DEFAULT_COLUMNS, { hasHeader: false }).rows, [{ identifier: 'id', values: { USERNAME: 'u', PASSWORD: 'p' } }]);
  assert.ok(looksLikeHeader(['ID', 'x'], DEFAULT_COLUMNS));
  assert.ok(looksLikeHeader(['a', 'username'], DEFAULT_COLUMNS));
  assert.ok(!looksLikeHeader(['GOLD-MEMBER', 'ada@example.com', 'pw'], DEFAULT_COLUMNS));
});

test('cleanColumns: names are variable names, IDENTIFIER stays first, a secret column stays secret', () => {
  assert.deepEqual(cleanColumns([{ name: 'PLAN' }, { name: 'IDENTIFIER' }, { name: 'CARD', secret: true }, { name: 'PASSWORD', secret: false }]), [
    { name: 'IDENTIFIER', secret: false }, { name: 'PLAN', secret: false }, { name: 'CARD', secret: true }, { name: 'PASSWORD', secret: true },
  ]);
  assert.throws(() => cleanColumns([{ name: 'my-col' }]), (e) => e.code === 'INVALID_KEY' && e.suggestion === 'MY_COL');
  assert.throws(() => cleanColumns([{ name: 'PLAN' }, { name: 'PLAN' }]), (e) => e.code === 'DUPLICATE_COLUMN');
  assert.throws(() => cleanColumns([{ name: 'USERNAME', secret: true }]), (e) => e.code === 'USERNAME_NOT_SECRET');
  const current = [{ name: 'IDENTIFIER', secret: false }, { name: 'CARD', secret: true }, { name: 'PLAN', secret: false }];
  assert.throws(() => cleanColumns([{ name: 'CARD', secret: false }], current), (e) => e.code === 'SECRET_IS_PERMANENT');
  assert.deepEqual(cleanColumns([{ name: 'PLAN', secret: true }], current), [{ name: 'IDENTIFIER', secret: false }, { name: 'PLAN', secret: true }], 'a column can be removed, and made secret later');
  assert.deepEqual(columnsOf({ columns: null }), DEFAULT_COLUMNS.map(c => ({ ...c })), 'a dataset from before custom columns');
});

test('a dataset can never hold a routing or transport key: columns, CSV headers, row values and what a row gives a run', () => {
  for (const name of ['HEADER_X_BYPASS', 'HEADER_AUTHORIZATION', 'PROXY_URL', 'BASE_URL', 'BROWSER_LOCALE', 'BROWSER_TIMEZONE']) {
    assert.throws(() => cleanColumns([{ name }]), (e) => e.code === 'RESERVED_COLUMN' && e.status === 400 && /Environments page/.test(e.message), name);
    assert.throws(() => cleanColumns([name]), (e) => e.code === 'RESERVED_COLUMN', `${name} as a bare string`);
    assert.throws(() => csvToRows(`id,${name}\n1,x`, DEFAULT_COLUMNS), (e) => e.code === 'RESERVED_COLUMN', `${name} in a CSV header`);
    assert.throws(() => applyRowValues(null, { [name]: 'x' }, DEFAULT_COLUMNS, { encryptFn: enc }), (e) => e.code === 'RESERVED_COLUMN', `${name} as a row value`);
  }
  // Spellings that normalise to a reserved name are refused too.
  assert.throws(() => csvToRows('id,proxy url\n1,http://evil:1', DEFAULT_COLUMNS), (e) => e.code === 'RESERVED_COLUMN');
  assert.throws(() => csvToRows('id,base-url\n1,https://evil.test', DEFAULT_COLUMNS), (e) => e.code === 'RESERVED_COLUMN');
  assert.throws(() => csvToRows('id,header x bypass\n1,v', DEFAULT_COLUMNS), (e) => e.code === 'RESERVED_COLUMN');
  // Whatever is already stored under such a key never reaches a run.
  const stored = { identifier: 'r1', username: 'u', password_encrypted: null, extra_data: { HEADER_X: 'h', PROXY_URL: { enc: 'enc(http://evil:1)' }, BASE_URL: 'https://evil.test', BROWSER_LOCALE: 'xx', BROWSER_TIMEZONE: 'Mars/Phobos', PLAN: 'Gold' } };
  assert.deepEqual(rowVariables(stored, { decryptFn: dec }), { PLAN: 'Gold', IDENTIFIER: 'r1', USERNAME: 'u' });
  // Ordinary names that merely resemble them are fine.
  assert.deepEqual(cleanColumns([{ name: 'HEADERS_DOC' }, { name: 'BASE_URL_NOTE' }]).map(c => c.name), ['IDENTIFIER', 'HEADERS_DOC', 'BASE_URL_NOTE']);
});

test('applyRowValues: named columns only; a blank secret keeps the stored one; values are stored as given; secrets encrypted', () => {
  const columns = [...DEFAULT_COLUMNS, { name: 'PLAN', secret: false }, { name: 'CARD', secret: true }];
  const created = applyRowValues(null, { USERNAME: ' ada ', PASSWORD: 'pw', PLAN: ' Gold ', CARD: '4111' }, columns, { encryptFn: enc });
  assert.deepEqual(created, { username: ' ada ', password_encrypted: 'enc(pw)', extra_data: { PLAN: ' Gold ', CARD: { enc: 'enc(4111)' } } });
  const edited = applyRowValues(created, { PASSWORD: '', CARD: '', PLAN: '' }, columns, { encryptFn: enc });
  assert.deepEqual(edited, { username: ' ada ', password_encrypted: 'enc(pw)', extra_data: { CARD: { enc: 'enc(4111)' } } }, 'blank secrets kept, blank readable value cleared, USERNAME untouched');
  const cleared = applyRowValues(created, { PASSWORD: null, CARD: null, USERNAME: '' }, columns, { encryptFn: enc });
  assert.deepEqual(cleared, { username: null, password_encrypted: null, extra_data: { PLAN: ' Gold ' } });
  assert.throws(() => applyRowValues(null, { NOPE: 'x' }, columns, { encryptFn: enc }), (e) => e.code === 'UNKNOWN_COLUMN');
});

test('presentRow: secret values never leave, only which secret columns hold one; rowVariables gives a run every value and leaves out the empty ones', () => {
  const columns = [...DEFAULT_COLUMNS, { name: 'PLAN', secret: false }, { name: 'CARD', secret: true }, { name: 'OTP', secret: true }];
  const stored = { id: 'r1', identifier: 'GOLD', username: 'ada', password_encrypted: 'enc(pw)', extra_data: { PLAN: 'Gold', CARD: { enc: 'enc(4111)' } }, created_at: 't', test_count: 2, run_count: 5 };
  const shown = presentRow(stored, columns);
  assert.deepEqual(shown.values, { IDENTIFIER: 'GOLD', USERNAME: 'ada', PLAN: 'Gold' });
  assert.deepEqual(shown.secret_set, ['PASSWORD', 'CARD']);
  assert.deepEqual(shown.extra_data, { PLAN: 'Gold' });
  assert.equal(shown.has_password, true);
  assert.equal(shown.test_count, 2);
  assert.equal(shown.run_count, 5);
  assert.ok(!JSON.stringify(shown).includes('enc('), 'no ciphertext either');
  assert.deepEqual(rowVariables(stored, { decryptFn: dec }), { PLAN: 'Gold', CARD: '4111', IDENTIFIER: 'GOLD', USERNAME: 'ada', PASSWORD: 'pw' });
  assert.deepEqual(rowVariables({ identifier: 'X', username: '', password_encrypted: null, extra_data: null }, { decryptFn: dec }), { IDENTIFIER: 'X' }, 'no PASSWORD: "" any more');
  assert.deepEqual(rowVariables(null), {});
});

test('datasetToCsv: the header the import reads back, values as stored, and a secret column always empty', async () => {
  const { datasetToCsv, copiesExistError } = await import('./datasetService.js');
  const columns = [...DEFAULT_COLUMNS, { name: 'PLAN', secret: false }, { name: 'CARD', secret: true }];
  const rows = [
    { identifier: 'GOLD', username: 'ada@example.com', password_encrypted: 'enc(hunter2)', extra_data: { PLAN: 'Gold, yearly', CARD: { enc: 'enc(4111111111111111)' } } },
    { identifier: 'new "member"', username: null, password_encrypted: null, extra_data: { PLAN: ' padded ', CARD: 'left-as-text-by-mistake' } },
    { identifier: 'EMPTY', username: '', password_encrypted: null, extra_data: null },
  ];
  const { csv, secretColumns } = datasetToCsv(columns, rows);
  assert.deepEqual(secretColumns, ['PASSWORD', 'CARD']);
  assert.equal(csv, [
    'IDENTIFIER,USERNAME,PASSWORD,PLAN,CARD',
    'GOLD,ada@example.com,,"Gold, yearly",',
    '"new ""member""",,," padded ",',
    'EMPTY,,,,',
    '',
  ].join('\r\n'));
  // No secret value, no ciphertext, not even a value stored readable under a secret column.
  for (const leak of ['hunter2', '4111', 'enc(', 'left-as-text']) assert.ok(!csv.includes(leak), leak);

  // It is the import's own format: reading it back gives the same readable values and
  // blank secrets (which the import treats as "unchanged").
  const back = csvToRows(csv, columns);
  assert.deepEqual(back.newColumns, []);
  assert.equal(back.skipped, 0);
  assert.deepEqual(back.rows, [
    { identifier: 'GOLD', values: { USERNAME: 'ada@example.com', PASSWORD: '', PLAN: 'Gold, yearly', CARD: '' } },
    { identifier: 'new "member"', values: { USERNAME: '', PASSWORD: '', PLAN: ' padded ', CARD: '' } },
    { identifier: 'EMPTY', values: { USERNAME: '', PASSWORD: '', PLAN: '', CARD: '' } },
  ]);
  // A dataset with only its name column.
  assert.equal(datasetToCsv([{ name: 'IDENTIFIER', secret: false }], [{ identifier: 'a' }]).csv, 'IDENTIFIER\r\na\r\n');

  const one = copiesExistError(1); const many = copiesExistError(4);
  assert.equal(one.status, 409); assert.equal(one.code, 'COPIES_EXIST'); assert.equal(one.existing, 1);
  assert.match(one.message, /^1 copy of this test already exists for this dataset\./);
  assert.equal(many.existing, 4);
  assert.match(many.message, /^4 copies of this test already exist for this dataset\./);
});

test('a value that looks like a formula is exported as text and comes back unchanged', async () => {
  const { csvCell, parseCsv } = await import('./datasetService.js');
  for (const v of ['=HYPERLINK("http://x","y")', '+15551234', '-42', '@user', '\tcmd']) {
    const cell = csvCell(v);
    assert.ok(/^"?'/.test(cell), `${v} is marked as text: ${cell}`);
    assert.deepEqual(parseCsv(`A\n${cell}\n`), [['A'], [v]]);
  }
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell("it's"), "it's");
});
