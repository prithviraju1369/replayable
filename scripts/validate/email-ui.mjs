// The account-email pages in a real browser. Needs the dashboard on :3000 (optional
// confirmation) and a second dashboard on QA_REQUIRED_DASH (default :3093) whose backend
// requires confirmation.
import { chromium } from 'playwright';
import { db, testCase, finish } from './suite.mjs';
const OPT = 'http://localhost:3000', REQ = process.env.QA_REQUIRED_DASH || 'http://localhost:3093';
const stamp = Date.now().toString(36); const shots = process.argv[2];
const link = (to, kind) => { const body = db(`select coalesce(body_text,'') from email_outbox where to_email='${to}' and kind='${kind}' order by created_at desc limit 1`); const u = (body.match(/https?:\/\/\S+/) || [])[0]; return u ? new URL(u) : null; };
const on = (base, u) => base + u.pathname + u.search;
const b = await chromium.launch(); const text = (p) => p.locator('body').innerText();
const signup = async (p, base, email, password) => { await p.goto(base + '/'); await p.getByRole('button', { name: 'Create account' }).first().click(); await p.fill('input[type=email]', email); await p.fill('input[type=password]', password); await p.locator('button[type=submit]').click(); };
const shot = async (p, name) => { if (shots) await p.screenshot({ path: `${shots}/email-${name}.png` }); };

await testCase('U1', 'Required: a new account sees "Check your inbox" and nothing else until the link is opened', async (t) => {
  const ctx = await b.newContext(); const p = await ctx.newPage(); const email = `mail+ui${stamp}a@example.com`;
  await signup(p, REQ, email, 'Ui-password-1'); await p.getByText('Check your inbox').waitFor({ timeout: 15000 }).catch(() => {});
  let body = await text(p); await shot(p, 'gate');
  t.check('the gate names the address', /Check your inbox/.test(body) && body.includes(email), body.slice(0, 200));
  await p.goto(REQ + '/settings'); await p.waitForTimeout(1200); t.check('another page shows the gate too, not the app', /Check your inbox/.test(await text(p)));
  await p.getByRole('button', { name: 'I have confirmed it' }).click(); await p.waitForTimeout(1200); t.check('"I have confirmed it" before confirming keeps the gate', /Check your inbox/.test(await text(p)));
  const other = await ctx.newPage(); await other.goto(on(REQ, link(email, 'verify'))); await other.getByText(/confirmed/i).first().waitFor({ timeout: 10000 }).catch(() => {});
  body = await text(other); await shot(other, 'verified'); t.check('the link page says the address is confirmed', /confirmed/i.test(body) && !/no longer valid/i.test(body), body.slice(0, 200));
  await p.bringToFront(); await p.getByRole('button', { name: 'I have confirmed it' }).click().catch(() => {}); await p.waitForTimeout(2000);
  body = await text(p); t.check('the first tab is let into the app', !/Check your inbox/.test(body) && body.length > 100, body.slice(0, 160));
  await other.reload(); await other.waitForTimeout(1500); t.check('opening the link again says it is no longer valid', /no longer valid|already/i.test(await text(other)), (await text(other)).slice(0, 200));
  await ctx.close();
});

await testCase('U2', 'Optional: a new account gets in, with a reminder that can send the link', async (t) => {
  const ctx = await b.newContext(); const p = await ctx.newPage(); const email = `mail+ui${stamp}b@example.com`;
  await signup(p, OPT, email, 'Ui-password-1'); await p.getByText('not confirmed yet').waitFor({ timeout: 15000 }).catch(() => {});
  const body = await text(p); await shot(p, 'reminder'); t.check('the app opens with the reminder bar', /not confirmed yet/.test(body) && !/Check your inbox/.test(body), body.slice(0, 200));
  await p.getByRole('button', { name: 'Send confirmation link' }).click(); await p.waitForTimeout(1200); t.check('the reminder answers (sent a moment ago, as sign-up just sent one)', /Sent a moment ago|Link sent/.test(await text(p)));
  await p.goto(on(OPT, link(email, 'verify'))); await p.waitForTimeout(1500); await p.goto(OPT + '/'); await p.waitForTimeout(1500); t.check('after the link the reminder is gone', !/not confirmed yet/.test(await text(p)));
  await ctx.close();
});

await testCase('U3', 'Forgot password from the sign-in page through to signing in with the new one', async (t) => {
  const email = `mail+ui${stamp}b@example.com`; const ctx = await b.newContext(); const p = await ctx.newPage();
  await p.goto(OPT + '/'); await p.getByText('Forgot your password?').click(); await p.waitForURL(/forgot-password/);
  await p.fill('input[type=email]', email); await p.getByRole('button', { name: 'Send reset link' }).click(); await p.getByText(/1 hour/).waitFor({ timeout: 10000 }).catch(() => {});
  await shot(p, 'forgot-sent'); t.check('the page says to check the inbox', /1 hour/.test(await text(p)), (await text(p)).slice(0, 200));
  const u = link(email, 'reset'); t.check('a reset message was written', !!u && u.pathname === '/reset-password');
  await p.goto(on(OPT, u)); const pw = p.locator('input[type=password]');
  await pw.nth(0).fill('Brand-new-password-2'); await pw.nth(1).fill('Different-password-2'); await p.getByRole('button', { name: 'Set new password' }).click(); await p.waitForTimeout(800);
  t.check('two different entries are refused in the page', !/Your password is changed/.test(await text(p)), (await text(p)).slice(0, 200));
  await pw.nth(1).fill('Brand-new-password-2'); await p.getByRole('button', { name: 'Set new password' }).click(); await p.getByText('Your password is changed').waitFor({ timeout: 10000 }).catch(() => {});
  await shot(p, 'reset-done'); t.check('the page confirms the change', /Your password is changed/.test(await text(p)), (await text(p)).slice(0, 200));
  await p.goto(OPT + '/'); await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'Ui-password-1'); await p.locator('button[type=submit]').click(); await p.waitForTimeout(1500);
  t.check('the old password is refused at sign-in', await p.locator('input[type=password]').count() === 1);
  await p.fill('input[type=password]', 'Brand-new-password-2'); await p.locator('button[type=submit]').click(); const inApp = await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 }).then(() => true, () => false);
  t.check('the new password signs in', inApp);
  await p.goto(on(OPT, u)); await pw.nth(0).fill('Third-password-3'); await pw.nth(1).fill('Third-password-3'); await p.getByRole('button', { name: 'Set new password' }).click(); await p.getByText(/no longer valid/).waitFor({ timeout: 8000 }).catch(() => {});
  t.check('the used link offers to send a new one', /no longer valid/.test(await text(p)) && await p.getByText('Send a new link').count() === 1, (await text(p)).slice(0, 200));
  await ctx.close();
});

await b.close(); const failed = finish();
db(`delete from organizations where id in (select m.org_id from memberships m join users u on u.id = m.user_id where u.email like 'mail+ui%@example.com'); delete from users where email like 'mail+ui%@example.com'; delete from email_outbox where to_email like 'mail+ui%@example.com'`); process.exit(failed ? 1 : 0);
