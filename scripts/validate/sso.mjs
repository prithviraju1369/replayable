// Single sign-on in a real browser, against a LOCAL OpenID Connect provider
// (backend/src/testing/mockOidcProvider.js) and DNS answers supplied by this script.
// No real identity provider (Okta, Microsoft Entra ID, Google Workspace) is involved.
//
//   node --env-file=.env scripts/validate/sso.mjs [--headed] [--shots <folder>]
//
// It starts its own backend (the real app, in this process, on BACKEND_PORT) and its own
// dashboard (Vite, on the port of DASHBOARD_URL), so nothing else may be using those ports.
// The env file needs SSO_ALLOW_INSECURE_ISSUER=true (the provider is http on 127.0.0.1),
// password sign-in on and a database with every migration applied.
import http from 'http';
import path from 'path';
import fs from 'fs';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { app } = await import(`${root}/backend/src/app.js`);
const { query } = await import(`${root}/backend/src/db/connection.js`);
const oidc = await import(`${root}/backend/src/lib/sso.js`);
const { startMockProvider } = await import(`${root}/backend/src/testing/mockOidcProvider.js`);

const headed = process.argv.includes('--headed');
const shotsDir = process.argv.includes('--shots') ? path.resolve(process.argv[process.argv.indexOf('--shots') + 1]) : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const dashboard = (process.env.DASHBOARD_URL || '').replace(/\/$/, '');
const backendPort = Number(process.env.BACKEND_PORT);
if (!dashboard || !backendPort || process.env.SSO_ALLOW_INSECURE_ISSUER !== 'true') { console.error('Needs DASHBOARD_URL, BACKEND_PORT and SSO_ALLOW_INSECURE_ISSUER=true'); process.exit(2); }
delete process.env.SSO_CALLBACK_URL;

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  — ${detail}`}`); };

const server = http.createServer(app);
await new Promise((resolve, reject) => server.once('error', reject).listen(backendPort, resolve));
const idp = await startMockProvider();
idp.autoApprove = false;                                   // a person (the driven browser) signs in on its page
idp.redirectUris = [`${dashboard}/api/auth/sso/callback`];
const txt = new Map();
oidc.deps.resolveTxt = async (name) => { if (!txt.has(name)) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' }); return txt.get(name).map(v => [v]); };

const vite = spawn(path.join(root, 'node_modules/.bin/vite'), ['--port', new URL(dashboard).port, '--strictPort'], {
  cwd: path.join(root, 'frontend'), env: { ...process.env, VITE_PROXY_TARGET: `http://localhost:${backendPort}`, VITE_API_BASE_URL: '/api' }, stdio: 'pipe',
});
for (let i = 0; ; i++) {
  try { if ((await fetch(dashboard)).ok) break; } catch { /* not up yet */ }
  if (i > 100) throw new Error('the dashboard did not start');
  await new Promise(r => setTimeout(r, 300));
}

const stamp = Date.now().toString(36);
const domain = `acme-${stamp}.test`;
const PASSWORD = 'correct horse battery';
const emails = [], orgIds = [];
async function api(p, { method = 'GET', token, body } = {}) {
  const res = await fetch(`http://localhost:${backendPort}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
async function register(label, email) {
  emails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, name: label, orgName: `${label} ${stamp}` } });
  if (r.status !== 201) throw new Error(`register failed: ${JSON.stringify(r.data)}`);
  orgIds.push(r.data.org.id);
  return r.data;
}

const browser = await chromium.launch({ headless: !headed });
const shot = async (page, name) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}.png`), fullPage: true }); };
const tokenOf = (page) => page.evaluate(() => localStorage.getItem('qa_auth_token'));
// The provider's own page: type who is signing in.
async function atProvider(page, email) {
  await page.waitForURL(u => u.toString().startsWith(idp.issuer), { timeout: 15000 });
  await page.fill('input[name="idp_email"]', email);
  await page.click('button[type="submit"]');
}

try {
  const owner = await register('Acme owner', `owner-${stamp}@people.test`);
  await query(`UPDATE organizations SET plan = 'enterprise' WHERE id = $1`, [owner.org.id]);
  const free = await register('Free owner', `free-${stamp}@people.test`);

  // ── A plan without single sign-on sees the upgrade explanation ────────────────────────
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(dashboard);
    await page.fill('input[type="email"]', free.user.email);
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => !!localStorage.getItem('qa_auth_token'));
    await page.goto(`${dashboard}/settings`);
    const section = page.locator('section#sso');
    await section.waitFor();
    check('Free: the section explains that single sign-on is part of Enterprise', await section.getByText('Single sign-on is part of Enterprise.').isVisible());
    check('Free: no provider form is offered', await section.getByText('Issuer address').count() === 0);
    await page.goto(`${dashboard}/plan`);
    const row = page.locator('tr', { hasText: 'Single sign-on with your identity provider' });
    await row.waitFor();
    const cells = await row.locator('td').allInnerTexts();
    check('Plan page: single sign-on is listed, for Enterprise only', cells.slice(1).join('|') === '—|—|✓', cells.join('|'));
    await shot(page, '1-plan');
    await ctx.close();
  }

  // ── The owner sets it up in Settings ─────────────────────────────────────────────────
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  await page.goto(dashboard);
  await page.fill('input[type="email"]', owner.user.email);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => !!localStorage.getItem('qa_auth_token'));
  await page.goto(`${dashboard}/settings`);
  const section = page.locator('section#sso');
  await section.waitFor();
  check('Settings: the redirect address to paste into the provider is shown', await section.getByLabel('Redirect address').inputValue() === `${dashboard}/api/auth/sso/callback`);
  check('Settings: "Require SSO" cannot be switched on yet', await section.locator('input[type="checkbox"]').isDisabled());

  await section.getByLabel('Issuer address').fill('http://127.0.0.1:9');
  await section.getByLabel('Client ID').fill(idp.clientId);
  await section.getByLabel('Client secret').fill(idp.clientSecret);
  const [refusal] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/settings/sso') && r.request().method() === 'PUT'), section.getByRole('button', { name: 'Save', exact: true }).click()]);
  const refusalBody = await refusal.json();
  check('Settings: an issuer that does not answer is refused when saving', refusal.status() === 400 && refusalBody.code === 'SSO_ISSUER_UNREACHABLE', JSON.stringify(refusalBody));
  await page.getByText(refusalBody.error).first().waitFor({ timeout: 5000 }).then(() => check('Settings: the refusal is shown to the person', true), () => check('Settings: the refusal is shown to the person', false, refusalBody.error));
  await section.getByLabel('Issuer address').fill(idp.issuer);
  await section.getByRole('button', { name: 'Save', exact: true }).click();
  await section.getByText(`Saved, ending ${idp.clientSecret.slice(-4)}`).waitFor();
  check('Settings: the provider is saved; only the last four characters of the secret show', await section.getByLabel('Client secret').inputValue() === '');
  check('Settings: the secret is nowhere in the page', !(await page.content()).includes(idp.clientSecret));

  await section.getByLabel('Email domain to add').fill('gmail.com');
  await section.getByRole('button', { name: 'Add domain' }).click();
  await page.getByText(/public mail service/).first().waitFor();
  check('Settings: a public mail domain is refused', true);
  await section.getByLabel('Email domain to add').fill(domain);
  await section.getByRole('button', { name: 'Add domain' }).click();
  await section.getByText(`_replayable-challenge.${domain}`).waitFor();
  const recordValue = (await section.getByText(/^replayable-verify=/).innerText()).trim();
  check('Settings: the DNS record to add is shown', /^replayable-verify=[\w-]{20,}$/.test(recordValue), recordValue);
  await section.getByRole('button', { name: 'Check', exact: true }).click();
  await section.getByText(/No TXT record was found/).waitFor();
  check('Settings: Check before the record exists says it was not found', await section.getByText('Not verified').isVisible());
  await shot(page, '2-settings-domain-pending');
  txt.set(`_replayable-challenge.${domain}`, [recordValue]);
  await section.getByRole('button', { name: 'Check', exact: true }).click();
  await section.getByText('Verified', { exact: true }).waitFor();
  check('Settings: with the record in DNS the domain is verified', true);

  // Test sign-in: a new tab, the provider's page, the result page; nobody is signed in.
  const [testTab] = await Promise.all([ownerCtx.waitForEvent('page'), section.getByRole('button', { name: 'Test sign-in' }).click()]);
  await atProvider(testTab, `probe@${domain}`);
  await testTab.getByText('The test sign-in worked').waitFor({ timeout: 15000 });
  check('Test sign-in: the round trip through the provider reports success', new URL(testTab.url()).pathname === '/sso/complete' && testTab.url().indexOf('#') === -1);
  await shot(testTab, '3-test-ok');
  await testTab.close();
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await section.getByText('worked').waitFor();
  check('Settings: the last test is shown as worked', await section.getByText(`(probe@${domain})`).isVisible());
  check('Test sign-in created no account', (await query('SELECT 1 FROM users WHERE email = $1', [`probe@${domain}`])).rowCount === 0);
  await shot(page, '4-settings-ready');

  // ── A new person signs in from the sign-in page ──────────────────────────────────────
  const ada = `ada@${domain}`;
  emails.push(ada);
  const adaCtx = await browser.newContext();
  const adaPage = await adaCtx.newPage();
  await adaPage.goto(`${dashboard}/runs`);
  await adaPage.getByRole('button', { name: 'Sign in with SSO' }).click();
  await shot(adaPage, '5-login-sso');
  await adaPage.getByLabel('Work email').fill(ada);
  await adaPage.getByRole('button', { name: 'Continue with SSO' }).click();
  await atProvider(adaPage, ada);
  await adaPage.waitForURL(`${dashboard}/runs`, { timeout: 15000 });
  await adaPage.waitForFunction(() => !!localStorage.getItem('qa_auth_token'));
  const adaToken = await tokenOf(adaPage);
  const adaMe = await api('/auth/me', { token: adaToken });
  check('Sign-in page → provider → back on the page asked for, signed in', adaMe.status === 200 && adaMe.data.user.email === ada, JSON.stringify(adaMe.data).slice(0, 200));
  check('The new person is a member of the organization, in a single sign-on session', adaMe.data.role === 'member' && adaMe.data.org.id === owner.org.id && adaMe.data.sso === true);
  await adaPage.getByLabel('Main navigation').waitFor({ state: 'attached' });
  check('The dashboard itself is showing, signed in as that person', (await adaPage.getByLabel('Main navigation').innerText()).includes(ada));
  await shot(adaPage, '6-signed-in');
  check('No code or secret is left in the address', !/[#?]/.test(adaPage.url()));

  // An address outside the proven domain, asserted by the same provider, is refused in words.
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(dashboard);
    await p.getByRole('button', { name: 'Sign in with SSO' }).click();
    await p.getByLabel('Work email').fill(`mallory@${domain}`);
    await p.getByRole('button', { name: 'Continue with SSO' }).click();
    await atProvider(p, free.user.email);                  // the provider vouches for somebody else's address
    await p.getByText('You are not signed in').waitFor({ timeout: 15000 });
    check('An address outside the verified domain is refused', await p.getByText(/outside the email domains/).isVisible() && !(await tokenOf(p)));
    await shot(p, '7-refused');
    await p.getByRole('button', { name: 'Back to sign in' }).click();
    await p.getByRole('button', { name: 'Sign in with SSO' }).click();
    await p.getByLabel('Work email').fill(`someone@unknown-${stamp}.test`);
    await p.getByRole('button', { name: 'Continue with SSO' }).click();
    await p.getByText(/not set up for this address/).waitFor({ timeout: 15000 });
    check('A domain nobody verified: single sign-on is not set up for this address', true);
    await ctx.close();
  }

  // ── Require SSO ──────────────────────────────────────────────────────────────────────
  // A member with a password of their own (confirmed address) in the same organization.
  const pat = `pat@${domain}`;
  emails.push(pat);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: owner.token, body: { email: pat, role: 'member' } });
  await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: 'Pat' } });
  await query('UPDATE users SET email_verified_at = NOW() WHERE email = $1', [pat]);
  await section.locator('input[type="checkbox"]').click();
  await page.getByRole('button', { name: 'Require SSO' }).click();
  await page.getByText('Single sign-on is now required').waitFor();
  check('Settings: "Require SSO" is switched on after the confirmation', await section.locator('input[type="checkbox"]').isChecked());
  await shot(page, '8-settings-required');
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(dashboard);
    await p.fill('input[type="email"]', pat);
    await p.fill('input[type="password"]', PASSWORD);
    await p.click('button[type="submit"]');
    await p.getByText(/requires single sign-on/).waitFor();
    check('Require SSO: a member\'s password no longer signs in, and the page offers single sign-on', !(await tokenOf(p)) && await p.getByRole('button', { name: 'Continue with SSO' }).isVisible());
    await shot(p, '9-password-refused');
    await p.getByRole('button', { name: 'Continue with SSO' }).click();
    await atProvider(p, pat);
    await p.waitForURL(u => u.origin === dashboard && u.pathname === '/', { timeout: 15000 });
    await p.getByLabel('Main navigation').waitFor({ state: 'attached' });
    const me = await api('/auth/me', { token: await tokenOf(p) });
    check('Require SSO: the same member gets in through the provider', me.data.user?.email === pat && me.data.sso === true);
    await ctx.close();
  }
  await page.reload();
  await page.locator('section#sso').waitFor();
  check('Require SSO: the owner\'s password session still works (the way to repair a broken provider)', (await api('/auth/me', { token: await tokenOf(page) })).status === 200);

  // ── The apps that sign in through the dashboard inherit it ───────────────────────────
  {
    const h = await api('/auth/handoff/start', { method: 'POST', body: { client: 'desktop', label: 'Validation' } });
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(`${dashboard}/connect?code=${h.data.code}&client=desktop`);
    await p.getByRole('button', { name: 'Sign in with SSO' }).click();
    await p.getByLabel('Work email').fill(ada);
    await p.getByRole('button', { name: 'Continue with SSO' }).click();
    await atProvider(p, ada);
    await p.waitForURL(u => u.pathname === '/connect', { timeout: 15000 });
    await p.getByRole('button', { name: /^Connect to / }).click();
    await p.getByText(/^Connected\./).waitFor();
    const claimed = await api(`/auth/handoff/${h.data.code}/claim`, { method: 'POST', body: { secret: h.data.secret } });
    const me = await api('/auth/me', { token: claimed.data.token });
    check('/connect (desktop app, extension): sign-in goes through the provider and the app gets a single sign-on session', claimed.status === 200 && me.data.user?.email === ada && me.data.sso === true);
    await shot(p, '10-connect');
    await ctx.close();
  }
  {
    // An assistant app (MCP): registered, then the person is sent to the dashboard's approval page.
    const crypto = await import('crypto');
    const redirectUri = 'http://localhost:9/callback';
    const client = await api('/oauth/register', { method: 'POST', body: { client_name: 'Validation app', redirect_uris: [redirectUri] } });
    const verifier = crypto.randomBytes(32).toString('base64url');
    const request = new URLSearchParams({ client_id: client.data.client_id, redirect_uri: redirectUri, response_type: 'code', state: 'st-1', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(`${dashboard}/oauth/authorize?${request}`);
    await p.getByRole('button', { name: 'Sign in with SSO' }).click();
    await p.getByLabel('Work email').fill(ada);
    await p.getByRole('button', { name: 'Continue with SSO' }).click();
    await atProvider(p, ada);
    await p.waitForURL(u => u.pathname === '/oauth/authorize', { timeout: 15000 });
    const [back] = await Promise.all([p.waitForRequest(r => r.url().startsWith(redirectUri), { timeout: 15000 }), p.getByRole('button', { name: 'Allow', exact: true }).click()]);
    const code = new URL(back.url()).searchParams.get('code');
    const tokenRes = await fetch(`http://localhost:${backendPort}/api/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier, client_id: client.data.client_id }) });
    const tokens = await tokenRes.json();
    const who = await api('/auth/me', { token: tokens.access_token });
    check('/oauth/authorize (MCP apps): sign-in goes through the provider, and the approved app works in that organization', tokenRes.status === 200 && who.status === 200 && who.data.org?.id === owner.org.id, JSON.stringify({ tokens: tokenRes.status, who: who.status }));
    await ctx.close();
  }
} catch (err) {
  failed++;
  console.log(`FAIL  the script stopped: ${err.stack || err.message}`);
} finally {
  await browser.close();
  vite.kill();
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgIds]);
  await query('DELETE FROM users WHERE id = ANY($1)', [rows.map(r => r.id)]);
  await idp.close();
  await new Promise(r => server.close(r));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
