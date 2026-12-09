// A test that runs another test's steps (backend lib/includedTests.js), with the real
// engines: "Sign in" is its own test with a recorded secret; "Account" runs its steps and
// then looks at the page. Then the shared test is changed and the test that uses it
// follows. The tests are made through the API.
//   node shared-steps.mjs [hosted,cli,browser]     needs the dev stack; `browser` also the extension built for it (README.md)
import http from 'node:http';
import { state, must, call, runHosted, runCli, runBrowser, launchExt, summary } from './lib.mjs';

const PORT = Number(process.env.QA_SHARED_PORT || 8962);
const PAGE = `<!doctype html><title>Shop</title><h1>Shop</h1>
<p id="who">Not signed in</p>
<input id="user" placeholder="User"><input id="password" type="password" placeholder="Password"><button id="submit">Sign in</button>
<script>
  document.getElementById('submit').addEventListener('click', () => {
    const user = document.getElementById('user').value, pass = document.getElementById('password').value;
    document.getElementById('who').textContent = pass === 'pw-recorded-123' ? 'Signed in as ' + user : 'Wrong password';
  });
</script>`;
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(PAGE); }).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const css = (sel) => ({ locatorType: 'css', locatorValues: [sel] });
async function makeTest(title, steps) {
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: title + ' ' + Date.now(), metadata: { url: `${base}/` } }, s.token);
  await must('PUT', `/sessions/${made.session.id}/actions`, { actions: steps }, s.token);
  await must('PUT', `/sessions/${made.session.id}/complete`, {}, s.token);
  return made.session;
}
let x = null;
try {
  const signIn = await makeTest('Sign in', [
    step(1, 'navigate', { url: `${base}/login` }),
    step(2, 'fill', { ...css('#user'), value: 'ana' }),
    step(3, 'fill', { ...css('#password'), inputType: 'password', value: '{{PASSWORD}}', secretValue: 'pw-recorded-123' }),
    step(4, 'click', css('#submit')),
  ]);
  const account = await makeTest('Account', [
    step(1, 'navigate'),
    step(2, 'run-test', { url: null, value: JSON.stringify({ sessionId: signIn.id, title: signIn.title }) }),
    step(3, 'assert-text-visible', { value: 'Signed in as ana' }),
  ]);
  // A run in the person's own browser gets its values back in the steps, so one that would
  // carry a RECORDED secret is only for the person who recorded it, owners and admins
  // (never a key, which is what this harness signs the recorder in with). The same pair
  // without a secret is what the browser replays here.
  const signInOpen = await makeTest('Sign in, nothing private', [
    step(1, 'navigate', { url: `${base}/login` }),
    step(2, 'fill', { ...css('#user'), value: 'ana' }),
    step(3, 'fill', { ...css('#password'), value: 'pw-recorded-123' }),
    step(4, 'click', css('#submit')),
  ]);
  const accountOpen = await makeTest('Account, nothing private', [
    step(1, 'navigate'),
    step(2, 'run-test', { url: null, value: JSON.stringify({ sessionId: signInOpen.id, title: signInOpen.title }) }),
    step(3, 'assert-text-visible', { value: 'Signed in as ana' }),
  ]);
  const kinds = (process.argv[2] || 'hosted,cli,browser').split(',');
  if (kinds.includes('browser')) x = await launchExt();
  const run = { hosted: () => runHosted(account.id), cli: () => runCli(account.id), browser: () => runBrowser(x, accountOpen.id) };
  const user = async (name) => {
    for (const shared of [signIn, signInOpen]) {
      const acts = (await must('GET', `/sessions/${shared.id}`, undefined, s.token));
      const fill = (acts.actions || acts.session?.actions || []).find(a => a.sequence === 2);
      await must('PUT', `/sessions/actions/${fill.id}`, { value: name }, s.token);
    }
  };
  if (kinds.includes('browser')) {
    const refused = await x.send({ type: 'START_BROWSER_RUN', sessionId: account.id });
    const again = refused?.needsConfirm ? await x.send({ type: 'START_BROWSER_RUN', sessionId: account.id, confirmedHosts: refused.hosts }) : refused;
    check(/private values typed while it was recorded/.test(again?.error || ''), `browser: a run that would carry the shared test's recorded password is not handed to a key (${(again?.error || JSON.stringify(again)).slice(0, 90)})`);
  }
  for (const w of kinds) {
    const sharedId = w === 'browser' ? signInOpen.id : signIn.id;
    await user('ana');
    const good = await run[w]();
    console.log(`${w}, the shared test as it is: ${summary(good)}`);
    check(good.run.status === 'completed' && good.results.length === 6, `${w}: passes, as six steps: its own two and the four of the test it runs (${good.results.length})`);
    const brought = good.results.filter(r => r.from_test);
    check(brought.length === 4 && brought.every(r => r.from_test.id === sharedId && r.from_test.at === 2) && brought.map(r => r.sequence).join() === '2,3,4,5', `${w}: each brought step says whose it is (steps ${brought.map(r => r.sequence).join(', ')})`);
    if (w !== 'browser') check(!JSON.stringify(good.results).includes('pw-recorded-123'), `${w}: the shared test's recorded password was typed, and is not on the run`);
    await user('bob');
    const followed = await run[w]();
    console.log(`${w}, the shared test changed to sign in as bob: ${summary(followed)}`);
    const bad = followed.results.filter(r => r.status === 'failed');
    check(followed.run.status === 'failed' && bad.length === 1 && bad[0].sequence === 6 && !bad[0].from_test, `${w}: the test that uses it follows the change: its own last step fails (${bad.map(r => r.sequence).join(',')})`);
  }
  await user('ana');
  // A step that names a test that is gone refuses the run, in words.
  const lost = await makeTest('Lost', [step(1, 'navigate'), step(2, 'run-test', { url: null, value: JSON.stringify({ sessionId: '99999999-9999-4999-8999-999999999999', title: 'Old sign in' }) })]);
  const refused = await call('POST', `/sessions/${lost.id}/run`, { execution: 'hosted' }, s.token);
  check(refused.status === 422 && /Step 2 runs the steps of “Old sign in”, which no longer exists/.test(JSON.stringify(refused._raw || refused)), `a step that names a test that is gone refuses the run (${refused.status})`);
  console.log('tests', account.id, signIn.id);
} finally { await x?.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
