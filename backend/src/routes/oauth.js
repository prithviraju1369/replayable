// HTTP side of services/oauthService.js. Three routers:
//   wellKnownRouter  — mounted at the site root: the two metadata documents apps look for
//   publicOauthRouter — /api/oauth: register, token, revoke, and the check the approval
//                       page makes before anybody is signed in. Open to any origin (an app
//                       running in a browser must be able to call them) and limited per address.
//   protectedOauthRouter — /api/oauth after requireAuth: the person's answer, and the
//                       connected apps list in Settings. A signed-in person only.
import express from 'express';
import rateLimit from 'express-rate-limit';
import * as oauth from '../services/oauthService.js';
import * as audit from '../services/auditService.js';
import { toolList, PROTOCOL_VERSIONS } from './mcp.js';

const noStore = (res) => res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');

function oauthFail(res, err) {
  if (err instanceof oauth.OAuthError) {
    if (err.status === 401) res.set('WWW-Authenticate', 'Basic realm="oauth"');
    return noStore(res).status(err.status).json({ error: err.error, error_description: err.description });
  }
  console.error('oauth route error:', err);
  return noStore(res).status(500).json({ error: 'server_error', error_description: 'Something went wrong on our side.' });
}

export const wellKnownRouter = express.Router();
const meta = (build) => (_req, res) => res.set('Cache-Control', 'public, max-age=300').json(build());
// The protected-resource document is asked for with and without the resource's path; the
// authorization-server one sometimes with a path too, and under its OpenID name by older apps.
wellKnownRouter.get(['/oauth-protected-resource', '/oauth-protected-resource/api/mcp'], meta(() => oauth.resourceMetadata()));
wellKnownRouter.get(['/oauth-authorization-server', '/oauth-authorization-server/api/mcp', '/openid-configuration', '/openid-configuration/api/mcp'], meta(() => oauth.serverMetadata()));

// The MCP server card (the proposed /.well-known/mcp discovery document): what the server
// is, where it answers, how to sign in and which tools it has, so an assistant or a registry
// can learn all of it without a session. Read-only and the same for everyone.
export function serverCard() {
  const resource = oauth.resourceMetadata();
  return {
    name: 'replayable',
    title: 'Replayable',
    description: 'Find your recorded end-to-end web tests, run them and read step-by-step results.',
    version: '1.0.0',
    websiteUrl: `${resource.resource.replace(/\/api\/mcp$/, '')}/docs#mcp`,
    documentationUrl: `${resource.resource.replace(/\/api\/mcp$/, '')}/docs#mcp`,
    protocolVersions: PROTOCOL_VERSIONS,
    remotes: [{ type: 'streamable-http', url: resource.resource }],
    authentication: { required: true, type: 'oauth2', protectedResourceMetadata: `${resource.resource.replace(/\/api\/mcp$/, '')}/.well-known/oauth-protected-resource/api/mcp`, authorizationServers: resource.authorization_servers, scopes: resource.scopes_supported },
    capabilities: { tools: { listChanged: false } },
    tools: toolList().map(t => ({ name: t.name, title: t.title, description: t.description, annotations: t.annotations })),
  };
}
wellKnownRouter.get(['/mcp', '/mcp.json', '/mcp/server-card.json'], meta(serverCard));

// OpenAI's check that we control this host, for a listing in its directory: the token it
// gives at submission, as plain text. Unset = 404.
wellKnownRouter.get('/openai-apps-challenge', (_req, res) => {
  const token = String(process.env.OPENAI_APPS_CHALLENGE || '').trim();
  if (!/^[A-Za-z0-9._~-]{8,200}$/.test(token)) return res.status(404).type('text/plain').send('Not found');
  res.type('text/plain').send(token);
});

export const publicOauthRouter = express.Router();
const limit = (n, minutes) => rateLimit({ windowMs: minutes * 60 * 1000, limit: n, standardHeaders: true, legacyHeaders: false, message: { error: 'temporarily_unavailable', error_description: 'Too many requests. Try again in a few minutes.' } });
// Generous on purpose: a hosted assistant (claude.ai, ChatGPT) registers and exchanges for all
// of its users from a handful of addresses, so a limit per address is a limit per assistant.
const scale = Number(process.env.OAUTH_RATE_SCALE || 1);

// Client credentials arrive in the form body or as HTTP Basic.
function clientCredentials(req) {
  const header = String(req.headers.authorization || '');
  if (header.startsWith('Basic ')) {
    const text = Buffer.from(header.slice(6), 'base64').toString('utf8'), i = text.indexOf(':');
    if (i > 0) return { client_id: decodeURIComponent(text.slice(0, i)), client_secret: decodeURIComponent(text.slice(i + 1)) };
  }
  return { client_id: req.body?.client_id, client_secret: req.body?.client_secret };
}

publicOauthRouter.post('/register', limit(600 * scale, 60), express.json({ limit: '20kb' }), async (req, res) => {
  try { noStore(res).status(201).json(await oauth.registerClient(req.body || {})); }
  catch (err) { oauthFail(res, err); }
});

publicOauthRouter.post('/token', limit(3000 * scale, 5), express.urlencoded({ extended: false, limit: '20kb' }), express.json({ limit: '20kb' }), async (req, res) => {
  try {
    const b = req.body || {}, who = clientCredentials(req);
    if (b.grant_type === 'authorization_code') return noStore(res).json(await oauth.exchangeCode({ ...who, code: b.code, redirect_uri: b.redirect_uri, code_verifier: b.code_verifier }));
    if (b.grant_type === 'refresh_token') return noStore(res).json(await oauth.refreshTokens({ ...who, refresh_token: b.refresh_token }));
    throw new oauth.OAuthError('unsupported_grant_type', 'grant_type must be authorization_code or refresh_token');
  } catch (err) { oauthFail(res, err); }
});

publicOauthRouter.post('/revoke', limit(120 * scale, 5), express.urlencoded({ extended: false, limit: '20kb' }), express.json({ limit: '20kb' }), async (req, res) => {
  try {
    const ended = await oauth.revokeToken({ ...clientCredentials(req), token: req.body?.token });
    if (ended) await audit.record(req, { orgId: ended.orgId, action: 'app.removed', actor: { type: 'app', userId: ended.userId, email: ended.email, label: ended.app }, target: { type: 'app', id: ended.clientId, name: ended.app }, details: { connectedBy: ended.email } });
    noStore(res).status(200).json({});
  }
  catch (err) { oauthFail(res, err); }
});

// What the approval page shows: the app's name and where the person will be sent back to.
const REQUEST_FIELDS = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];
const requestOf = (src = {}) => Object.fromEntries(REQUEST_FIELDS.filter((k) => typeof src[k] === 'string').map((k) => [k, src[k]]));
publicOauthRouter.get('/authorize/check', limit(300 * scale, 5), async (req, res) => {
  try { noStore(res).json({ ok: true, ...(await oauth.inspectRequest(requestOf(req.query))) }); }
  catch (err) { console.error('oauth check error:', err); res.status(500).json({ ok: false, error: 'Internal server error' }); }
});

export const protectedOauthRouter = express.Router();
// A person, signed in with their own full session: not a key, not an app's token, not a
// session cut down to one job.
function requirePerson(req, res, next) {
  if (req.auth?.type !== 'user' || req.auth.scope) return res.status(403).json({ ok: false, error: 'Sign in to do this' });
  return next();
}
const manages = (req) => req.auth.role === 'owner' || req.auth.role === 'admin';

protectedOauthRouter.post('/authorize', requirePerson, async (req, res) => {
  try {
    const out = await oauth.decide({ params: requestOf(req.body?.request), allow: req.body?.decision === 'allow', userId: req.auth.userId, orgId: req.orgId });
    if (out.approved) await audit.record(req, { action: 'app.approved', target: { type: 'app', id: out.approved.clientId, name: out.approved.app }, details: { returnsTo: out.approved.returnsTo } });
    noStore(res).json({ ok: true, redirect: out.redirect });
  } catch (err) {
    if (err instanceof oauth.OAuthError) return res.status(400).json({ ok: false, error: err.description, returnTo: err.returnTo || null });
    console.error('oauth authorize error:', err);
    res.status(500).json({ ok: false, error: 'Internal server error' });
  }
});

protectedOauthRouter.get('/grants', requirePerson, async (req, res) => {
  try { res.json({ ok: true, apps: await oauth.listGrants({ orgId: req.orgId, userId: req.auth.userId, manages: manages(req) }) }); }
  catch (err) { console.error('oauth grants error:', err); res.status(500).json({ ok: false, error: 'Internal server error' }); }
});

protectedOauthRouter.post('/grants/:id/revoke', requirePerson, async (req, res) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ ok: false, error: 'Not found' });
    const done = await oauth.revokeGrant({ id: req.params.id, orgId: req.orgId, userId: req.auth.userId, manages: manages(req) });
    if (!done) return res.status(404).json({ ok: false, error: 'Not found' });
    await audit.record(req, { action: 'app.removed', target: { type: 'app', id: done.clientId, name: done.app }, details: { connectedBy: done.email } });
    res.json({ ok: true });
  } catch (err) { console.error('oauth revoke error:', err); res.status(500).json({ ok: false, error: 'Internal server error' }); }
});
