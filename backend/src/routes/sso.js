// Single sign-on (OpenID Connect). Rules: services/ssoService.js; protocol: lib/sso.js.
//
// Public, under /api/auth/sso (the sign-in rate limit applies):
//   GET  /start?email=…|org=…&cc=…&next=…  → 302 to the organization's identity provider
//   GET  /callback?code=…&state=…          → 302 to the dashboard's /sso/complete#code=…
//   POST /exchange { code, verifier }      → the session (the dashboard's normal one)
// Settings, under /api/orgs/current/settings/sso (owner or admin; changes need the
// feature `sso`):
//   GET /   PUT / { issuer, clientId, clientSecret }   DELETE /   PATCH /require { require }
//   POST /domains { domain }   POST /domains/:id/check   DELETE /domains/:id   POST /test
import { Router } from 'express';
import { requireOrg, requireRole } from '../middleware/auth.js';
import { signJwt, verifyJwt } from '../lib/tokens.js';
import * as sso from '../services/ssoService.js';
import * as audit from '../services/auditService.js';

const one = (v) => (typeof v === 'string' && v.length <= 4000 ? v : null);
const TEST_TICKET_SECONDS = 120;

// Every outcome of the browser legs ends on ONE fixed dashboard page; only a code from our
// own list travels in the address, never text from the provider or the request.
function toDashboard(res, fields) {
  const hash = new URLSearchParams(Object.entries(fields).filter(([, v]) => v != null)).toString();
  res.set('Cache-Control', 'no-store');
  res.redirect(302, `${sso.dashboardUrl()}/sso/complete#${hash}`);
}

const COOKIE_PATH = '/api/auth/sso';
function cookie(name, value, maxAge) {
  const secure = sso.redirectUri().startsWith('https://') ? '; Secure' : '';
  return `${name}=${value}; Max-Age=${maxAge}; Path=${COOKIE_PATH}; HttpOnly; SameSite=Lax${secure}`;
}
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export const publicSsoRouter = Router();

publicSsoRouter.get('/start', async (req, res) => {
  const ticket = one(req.query.test);
  try {
    let options;
    if (ticket) {
      // "Test sign-in" from Settings: a short-lived ticket an owner or admin was given.
      // It is not a session (no `sub`, no `org`), so it opens nothing else.
      const t = verifyJwt(ticket);
      if (!t?.ssoTest || t.sub || t.org) return toDashboard(res, { error: 'SSO_STATE_INVALID', test: 'failed' });
      options = { org: t.ssoTest, purpose: 'test' };
    } else {
      options = { email: one(req.query.email), org: one(req.query.org), pageChallenge: one(req.query.cc), returnTo: one(req.query.next) || '/' };
      if (!options.email && !options.org) return toDashboard(res, { error: 'SSO_NOT_AVAILABLE' });
    }
    const out = await sso.begin(options);
    res.append('Set-Cookie', cookie(out.cookieName, out.cookieValue, out.maxAge));
    res.set('Cache-Control', 'no-store');
    res.redirect(302, out.url);
  } catch (err) {
    const known = typeof err.code === 'string' && err.code.startsWith('SSO_');
    if (!known && err.code !== 'BAD_INPUT') console.error('sso start error:', err);
    toDashboard(res, { error: known ? err.code : 'SSO_FAILED', ...(ticket ? { test: 'failed' } : {}) });
  }
});

publicSsoRouter.get('/callback', async (req, res) => {
  const state = one(req.query.state);
  const name = state ? sso.cookieNameFor(state) : null;
  try {
    const out = await sso.finish({ state, code: one(req.query.code), providerError: one(req.query.error), cookieValue: name ? readCookie(req, name) : null });
    if (name) res.append('Set-Cookie', cookie(name, '', 0));
    if (out.purpose === 'test') return toDashboard(res, out.ok ? { test: 'ok' } : { test: 'failed', error: out.error });
    if (!out.ok) return toDashboard(res, { error: out.error });
    toDashboard(res, { code: out.resultCode });
  } catch (err) {
    console.error('sso callback error:', err);
    toDashboard(res, { error: 'SSO_FAILED' });
  }
});

publicSsoRouter.post('/exchange', async (req, res) => {
  try {
    const { session, returnTo } = await sso.exchange({ code: one(req.body?.code), verifier: one(req.body?.verifier) });
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, ...session, returnTo });
  } catch (err) {
    if (err.code === 'SSO_CODE_INVALID') return res.status(410).json({ ok: false, code: err.code, error: err.message });
    if (err.code === 'SSO_SESSION_ORG_ONLY' || err.code === 'FORBIDDEN' || err.code === 'NO_ORG') return res.status(403).json({ ok: false, code: err.code, error: err.message });
    console.error('sso exchange error:', err);
    res.status(500).json({ ok: false, error: 'Internal server error' });
  }
});

const STATUS = { BAD_INPUT: 400, BAD_DOMAIN: 400, PUBLIC_DOMAIN: 400, DOMAIN_TAKEN: 409, SSO_NOT_READY: 409, NOT_FOUND: 404,
  SSO_BAD_ISSUER: 400, SSO_DISCOVERY_FAILED: 400, SSO_ISSUER_UNREACHABLE: 400 };
function fail(res, err) {
  const status = STATUS[err.code] || 500;
  if (status === 500) console.error('sso settings error:', err);
  res.status(status).json({ ok: false, code: status === 500 ? undefined : err.code, error: status === 500 ? 'Internal server error' : err.message });
}

const MANAGE = requireRole('owner', 'admin');
// Changing WHICH provider is believed, which domains it speaks for, or whether it is
// required is the owner's alone: an admin who could point the organization at a provider
// of their own could then sign in as the owner's address. Admins may look and test.
const OWNER = requireRole('owner');
export const ssoSettingsRouter = Router();
ssoSettingsRouter.use(requireOrg, MANAGE);

const view = async (orgId) => ({ ok: true, feature: true, ...(await sso.summary(orgId)) });

ssoSettingsRouter.get('/', async (req, res) => {
  try { res.json(await view(req.orgId)); } catch (err) { fail(res, err); }
});

// The audit log gets one line for each thing that really changed (the client secret never goes near it).
const PROVIDER = { type: 'sso_provider', name: 'Single sign-on' };
const note = (req, action, extra = {}) => audit.record(req, { action, target: PROVIDER, ...extra });
const noteDomain = (req, action, d) => audit.record(req, { action, target: { type: 'sso_domain', id: d.id, name: d.domain } });

ssoSettingsRouter.put('/', OWNER, async (req, res) => {
  try {
    const before = await sso.summary(req.orgId);
    await sso.saveConfig(req.orgId, req.body || {});
    const after = await view(req.orgId);
    const secretReplaced = !!String(req.body?.clientSecret || '').trim();
    if (!before.configured || before.issuer !== after.issuer || before.clientId !== after.clientId || secretReplaced) await note(req, 'sso.provider_saved', { details: { issuer: after.issuer, secretReplaced } });
    if (before.requireSso && !after.requireSso) await note(req, 'sso.required_off');
    res.json(after);
  } catch (err) { fail(res, err); }
});

// Removing things and switching the requirement OFF are always allowed (also after a downgrade).
ssoSettingsRouter.delete('/', OWNER, async (req, res) => {
  try {
    const before = await sso.summary(req.orgId);
    await sso.deleteConfig(req.orgId);
    if (before.configured) await note(req, 'sso.provider_removed', { details: { issuer: before.issuer } });
    res.json(await view(req.orgId));
  } catch (err) { fail(res, err); }
});

ssoSettingsRouter.patch('/require', OWNER, async (req, res) => {
  try {
    const before = await sso.summary(req.orgId);
    await sso.setRequire(req.orgId, req.body?.require === true);
    const after = await view(req.orgId);
    if (before.requireSso !== after.requireSso) await note(req, after.requireSso ? 'sso.required_on' : 'sso.required_off');
    res.json(after);
  } catch (err) { fail(res, err); }
});

ssoSettingsRouter.post('/domains', OWNER, async (req, res) => {
  try {
    const had = new Set((await sso.listDomains(req.orgId)).map(d => d.id));
    for (const d of await sso.addDomain(req.orgId, req.body?.domain)) if (!had.has(d.id)) await noteDomain(req, 'sso.domain_added', d);
    res.status(201).json(await view(req.orgId));
  } catch (err) { fail(res, err); }
});

ssoSettingsRouter.post('/domains/:id/check', OWNER, async (req, res) => {
  try {
    const before = (await sso.listDomains(req.orgId)).find(d => d.id === req.params.id);
    const r = await sso.checkDomain(req.orgId, req.params.id);
    if (r.verified && before && !before.verified) await noteDomain(req, 'sso.domain_verified', before);
    res.json({ ...(await view(req.orgId)), check: { verified: r.verified, found: r.found, reason: r.reason || null } });
  } catch (err) { fail(res, err); }
});

ssoSettingsRouter.delete('/domains/:id', OWNER, async (req, res) => {
  try {
    const gone = (await sso.listDomains(req.orgId)).find(d => d.id === req.params.id);
    await sso.removeDomain(req.orgId, req.params.id);
    if (gone) await noteDomain(req, 'sso.domain_removed', gone);
    res.json(await view(req.orgId));
  } catch (err) { fail(res, err); }
});

// A full round trip through the provider that signs nobody in and creates nothing; the
// result is stored on the configuration (lastTest) and is what "Require SSO" waits for.
ssoSettingsRouter.post('/test', async (req, res) => {
  try {
    const s = await sso.summary(req.orgId);
    if (!s.configured) return res.status(409).json({ ok: false, code: 'SSO_NOT_READY', error: 'Save the identity provider first.' });
    const ticket = signJwt({ ssoTest: req.orgId, by: req.auth.userId || null }, { ttlSeconds: TEST_TICKET_SECONDS });
    res.json({ ok: true, url: `${sso.dashboardUrl()}/api/auth/sso/start?test=${encodeURIComponent(ticket)}` });
  } catch (err) { fail(res, err); }
});
