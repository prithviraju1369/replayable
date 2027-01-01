import path from 'path';
import fs from 'fs';
import { shopAddress } from './lib/practiceShop.js';
import { plainErrors, bodyError } from './lib/plainErrors.js';
import { noteNul, cleanBody } from './lib/withoutNul.js';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import rateLimit from 'express-rate-limit';
import { createHash } from 'node:crypto';
import projectRoutes from './routes/projects.js';
import splitMergeRoutes from './routes/splitMerge.js';
import sessionRoutes from './routes/sessions.js';
import runRoutes from './routes/runs.js';
import runAiRoutes from './routes/runAi.js';
import reportRoutes from './routes/reports.js';
import jiraRoutes from './routes/jira.js';
import zephyrRoutes from './routes/zephyr.js';
import traceabilityRoutes from './routes/traceability.js';
import environmentRoutes from './routes/environments.js';
import datasetRoutes from './routes/datasets.js';
import savedBatchRoutes from './routes/savedBatches.js';
import dynamicPlaceholderRoutes from './routes/dynamicPlaceholders.js';
import pageElementRoutes from './routes/pageElements.js';
import copyStepsRoutes from './routes/copySteps.js';
import figmaProxyRoutes from './routes/figmaProxy.js';
import exportImportRoutes from './routes/exportImport.js';
import codeImportRoutes from './routes/codeImport.js';
import { OAUTH_ACCESS_PREFIX, requireAuth, requireVerifiedEmail } from './middleware/auth.js';
import { requireAccess } from './middleware/access.js';
import { emailConfig } from './services/emailService.js';
import { keyScope } from './middleware/keyScope.js';
import { viewOnly } from './middleware/viewOnly.js';
import { orgScope, canonicalPath } from './middleware/scope.js';
import { buildOpenApi } from './lib/openapi.js';
import { createMcpRouter } from './routes/mcp.js';
import { publicAuthRouter, protectedAuthRouter } from './routes/auth.js';
import { publicSsoRouter, ssoSettingsRouter } from './routes/sso.js';
import orgRoutes from './routes/orgs.js';
import auditLogRoutes from './routes/auditLog.js';
import workerRoutes from './routes/workers.js';
import agentRoutes, { agentSettingsRouter } from './routes/agent.js';
import { gridRouter, gridSettingsRouter } from './routes/grid.js';
import supportRoutes, { onboardingRouter } from './routes/support.js';
import integrationsRoutes from './routes/integrations.js';
import metricsRoutes from './routes/metrics.js';
import staffRoutes from './routes/staff.js';
import agentCloudRoutes, { liveViewRouter, isFramePath } from './routes/agentCloud.js';
import { createPulseRouter } from './routes/pulse.js';
import { createStatusRouter } from './routes/status.js';
import { wellKnownRouter, publicOauthRouter, protectedOauthRouter } from './routes/oauth.js';
import { serverEvents } from './middleware/serverEvents.js';
import { agentRunScope } from './middleware/agentRunScope.js';
import { requestLogger, logger } from './lib/log.js';
import { resolveUrl as resolveScreenshotUrl, readScreenshot, isS3Configured } from './services/storageService.js';
import { screenshotLinkOpens } from './lib/screenshotLinks.js';

export const app = express();

// Browser callers are the dashboard (ALLOWED_ORIGINS) and the extension's own pages and
// service worker (chrome-extension:// origin). The extension's content script used to
// call the backend from inside the recorded page, which carried that page's origin and
// forced this to allow everything; every page-side call now goes through the service
// worker (BACKEND_FETCH), so the allow-list is back. Requests without an Origin (workers,
// the CLI, the desktop app's main process, curl) are not CORS requests at all. Auth is
// still the bearer token; this only stops other sites' scripts from reading responses.
export function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://')) return true;
  return config.allowedOrigins.includes(origin);
}

app.disable('x-powered-by');
// Behind a load balancer or reverse proxy the client address is in X-Forwarded-For. Set
// TRUST_PROXY to the number of proxies in front of this process (1 behind nginx or one
// ALB). Without it every customer shares one rate-limit bucket; never set it higher than
// the real hop count, or clients can forge their address.
if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); // the dashboard and extension load evidence from here
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
// The live view's pictures (ten a second per agent run) are not worth a log line each.
app.use(requestLogger({ skip: (req) => req.path === '/health' || (req.method === 'POST' && isFramePath(req.path.replace(/^\/api/, ''))) }));
// The practice shop (/demo) and the docs page (/docs) from site/: pages anybody may open (the
// dashboard's dev server and its container pass these paths on to this process). The shop has an
// address of its own, where it can be recorded: /demo sends people there (lib/practiceShop.js).
const SITE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'site');
const shop = fs.existsSync(path.join(SITE, 'demo', 'serve.mjs')) ? import(path.join(SITE, 'demo', 'serve.mjs')) : null;
app.use((req, res, next) => {
  const elsewhere = shopAddress(req.originalUrl);
  if (elsewhere) return res.redirect(307, elsewhere);
  if (!shop || !/^\/demo(\/|$)/.test(req.path)) return next();
  shop.then(m => m.answer(req, res)).catch(next);
});
app.get(['/docs', '/docs.html'], (req, res, next) => {
  const file = path.join(SITE, 'docs.html');
  if (!fs.existsSync(file)) return next();
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.sendFile(file);
});
// One form of every API path. Express matches routes case-insensitively and decodes
// parameters, so guards that read the path (tenant scope, key scope) must see what the
// router sees; anything that needs decoding or normalising to get there is refused.
app.use('/api', (req, res, next) => {
  if (canonicalPath(req.path) == null) return res.status(400).json({ ok: false, error: 'Malformed request path' });
  next();
});
// Product analytics from the browser (site and dashboard). Before CORS and the API limits
// on purpose: any origin may report, it has its own limit, and it answers 204 whatever happens.
app.use('/api/pulse', createPulseRouter());
// What the public status page asks (a status page): three words and a time, the
// same for everybody. Before CORS, the API limits and sign-in; it has its own limit.
app.use('/api/status', createStatusRouter());
// The MCP endpoint and the standard sign-in for it (routes/oauth.js) are for other
// people's apps, some of which run in a browser on their own origin: any origin may call
// them. Nothing there is authenticated by a cookie, only by a bearer token the caller
// already holds, so this opens nothing to a page that has none.
const OPEN_TO_ANY_ORIGIN = /^\/(api\/(mcp|oauth)(\/|$)|\.well-known\/)/;
const openCors = cors({ origin: '*', exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id'], maxAge: 600 });
const strictCors = cors({
  origin: (origin, cb) => {
    if (isAllowedOrigin(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
});
app.use((req, res, next) => (OPEN_TO_ANY_ORIGIN.test(req.path) ? openCors : strictCors)(req, res, next));
app.use('/.well-known', wellKnownRouter);
app.use('/api/oauth', publicOauthRouter);        // register / token / revoke: the app has no token yet
app.use(plainErrors);
app.use(express.json({ limit: '50mb', verify: noteNul }));
app.use(cleanBody);
app.use('/api', serverEvents);                   // journey steps for analytics, recorded after a successful answer

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

const screenshotsDir = process.env.SCREENSHOTS_DIR || '/tmp/qa-screenshots';
const diskPictures = express.static(screenshotsDir, { dotfiles: 'deny', index: false, redirect: false });
// One picture of a run. Evidence is images only, served so that nothing in it can run as a page on this
// origin (an uploaded .html or .svg used to be served as a document next to the dashboard).
async function sendPicture(req, res, next) {
  const { runId, filename } = req.params;
  if (!/^[0-9a-f-]{36}$/i.test(runId) || !/^[A-Za-z0-9._-]{1,120}\.(png|jpe?g)$/i.test(filename)) return res.status(404).json({ ok: false, error: 'Not found' });
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Cache-Control', 'private, max-age=0');
  // The hosted pool shares this disk and writes its screenshots there (storage "runner"); only
  // uploaded evidence is in S3. Looking in S3 alone answered 404 for every hosted run.
  if (isS3Configured() && !fs.existsSync(path.join(screenshotsDir, runId, filename))) {
    // `direct`: for a card in an assistant, whose frame may load pictures from this address alone.
    if (req.query.direct === '1') {
      const picture = await readScreenshot(runId, filename).catch(() => null);
      return picture ? res.type(/\.png$/i.test(filename) ? 'png' : 'jpeg').send(picture) : res.status(404).json({ ok: false, error: 'Not found' });
    }
    try { return res.redirect(302, await resolveScreenshotUrl(`${runId}/${filename}`)); }
    catch (err) { return res.status(404).json({ ok: false, error: err.message }); }
  }
  req.url = `/${runId}/${filename}`;
  return diskPictures(req, res, () => res.status(404).json({ ok: false, error: 'Not found' }));
}
// An <img> sends no sign-in: a link the server signed opens its one picture until it ends
// (lib/screenshotLinks.js). Any other request goes on to the sign-in and the workspace check below.
app.get('/api/screenshots/:runId/:filename', (req, res, next) =>
  (screenshotLinkOpens(req.params.runId, req.params.filename, req.query) ? sendPicture(req, res, next) : next()));

// TODO(AWS cutover): once this sits behind a reverse proxy/load balancer, req.ip will
// reflect the proxy's address for every request unless `app.set('trust proxy', ...)` is
// configured for the real number of trusted hops — otherwise this limiter collapses all
// clients into one shared bucket. Decide the correct hop count at deploy time; don't set
// this blindly, since trusting an untrusted X-Forwarded-For enables IP spoofing.
// A worker reports every step, heartbeats every job and polls for leases: one busy laptop
// (or the whole hosted pool behind one address) passes 1000 requests in five minutes while
// doing nothing wrong, and a 429 there used to drop step results. That traffic gets its own
// much higher ceiling. The decision is made before authentication, so it is deliberately
// narrow: only the worker protocol's routes, and only when the bearer has the shape of a
// worker credential (a `qa_worker_`/`qa_ci_` key, the runner key or the legacy CI key). A made-up key of that
// shape still counts against the worker ceiling and is then refused by requireAuth.
const WORKER_ROUTE = /^\/(workers(\/|$)|runs\/[^/]+\/(results|status|network-log)$)/;
export function isWorkerTraffic(req, systemKeys = [process.env.RUNNER_KEY, process.env.QA_CI_KEY]) {
  if (!WORKER_ROUTE.test(req.path || '')) return false;
  if (req.path.startsWith('/runs/') && req.method !== 'PUT') return false;
  const header = req.headers?.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return false;
  return token.startsWith('qa_worker_') || token.startsWith('qa_ci_') || systemKeys.some(k => !!k && token === k);
}
// The live view of a cloud agent run: the runner posts the browser's pictures, about ten a
// second while something moves. Like worker traffic it must not count against the API's
// limit; unlike it, it is held by its own bound, per run, in the relay itself (pictures a
// second and bytes a picture, dropped when over: services/agentLive.js). Decided before
// sign-in, so narrow: that one route, and the runner key itself as the bearer.
export function isFrameTraffic(req, systemKeys = [process.env.RUNNER_KEY]) {
  if (req.method !== 'POST' || !isFramePath(req.path)) return false;
  const header = req.headers?.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  return !!token && systemKeys.some(k => !!k && token === k);
}
// An assistant app (Claude, ChatGPT) calls from its maker's few addresses, for everybody who uses it: one shared
// limit there, and a handful of people whose card follows a running test would hold up all the others. Counted by
// connection instead, with a high ceiling for the address. Decided before sign-in, so narrow: the bearer has the
// shape of such a connection's token, and the route is one the tools use (nothing public, nothing of sign-in).
const APP_ROUTE = { POST: /^\/(mcp|runs\/batch|sessions\/[^/]+\/run)\/?$/, GET: /^\/(projects|sessions|runs|environments|devices|saved-batches|traceability|orgs\/current\/entitlements)(\/|$)/ };
const bearerOf = (req) => (/^Bearer (.+)$/.exec(req.headers?.authorization || '')?.[1] || '').trim();
export const isAppTraffic = (req) => bearerOf(req).startsWith(OAUTH_ACCESS_PREFIX) && !!APP_ROUTE[req.method]?.test(req.path || '');
const limiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: Number(process.env.API_RATE_LIMIT || 1000), standardHeaders: true, legacyHeaders: false, skip: (req) => isWorkerTraffic(req) || isFrameTraffic(req) || isAppTraffic(req) });
const workerLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: 60000, standardHeaders: true, legacyHeaders: false, skip: (req) => !isWorkerTraffic(req) });
const appLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: Number(process.env.APP_RATE_LIMIT || 3000), standardHeaders: true, legacyHeaders: false, skip: (req) => !isAppTraffic(req), keyGenerator: (req) => createHash('sha256').update(bearerOf(req)).digest('hex') });
const appAddressLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: 60000, standardHeaders: false, legacyHeaders: false, skip: (req) => !isAppTraffic(req) });
app.use('/api', limiter);
app.use('/api', appAddressLimiter, appLimiter);
app.use('/api', workerLimiter);
// Sign-in surfaces get a much tighter limit per address than the product API: these are
// the routes a password guess, an invitation-token guess or a hand-off code guess goes to.
// GET /me ("who is signed in?") is no such route: every page load asks it, and the people of
// one office share one address, so 40 page loads there in five minutes held everybody
// up. Like every other read it counts against the API's limit.
export const outsideSignInLimit = (req) => req.method === 'GET' && (req.path === '/config' || req.path === '/me');
const authLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: Number(process.env.AUTH_RATE_LIMIT || 40), standardHeaders: true, legacyHeaders: false,
  skip: outsideSignInLimit,
  message: { ok: false, error: 'Too many attempts. Wait a few minutes and try again.' } });
app.use('/api/auth', authLimiter);
app.use('/api/auth/sso', publicSsoRouter);       // single sign-on: start, the provider's callback, the session
app.use('/api/auth', publicAuthRouter);          // register / login / google / invitations — no token yet
// The published API, machine-readable. Public: it describes operations, it holds no data.
app.get('/api/openapi.json', (_req, res) => res.set('Cache-Control', 'public, max-age=300').json(buildOpenApi({ serverUrl: `${(process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '')}/api` })));
// The live view of a cloud agent run, for an <img> (which sends no sign-in): opened only
// by a short-lived ticket for that one run (routes/agentCloud.js, services/agentLive.js).
app.use('/api/agent/cloud', liveViewRouter);
app.use('/api', requireAuth);
app.use('/api', requireVerifiedEmail(() => emailConfig().verification === 'required'));
app.use('/api', requireAccess);                   // invite only: nobody does anything before an administrator let them in
app.use('/api', keyScope);                        // worker and CI keys: only what their job needs
app.use('/api', viewOnly);                        // the viewer role: reads, never changes
app.use('/api', agentRunScope);                  // a run-only session: only that run's own test and project
app.use('/api/auth', protectedAuthRouter);
app.use('/api/orgs/current/audit-log', auditLogRoutes);   // read only: an owner or admin in person
app.use('/api/orgs', orgRoutes);
app.use('/api/workers', workerRoutes);
app.use('/api/agent/cloud', agentCloudRoutes);   // the agent run by a hosted runner, for a browser tab
app.use('/api/agent', agentRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/orgs/current/settings/agent', agentSettingsRouter);
app.use('/api/orgs/current/settings/browserstack', gridSettingsRouter);
app.use('/api/grid', gridRouter);
app.use('/api/orgs/current/onboarding', onboardingRouter);
app.use('/api/orgs/current/settings/integrations', integrationsRoutes);
app.use('/api/orgs/current/settings/sso', ssoSettingsRouter);   // single sign-on: provider, domains, require
app.use('/api/support', supportRoutes);
app.use('/api/oauth', protectedOauthRouter);     // the person's answer to an app, and their connected apps
app.use('/api/staff', staffRoutes);                // the admin page: STAFF_EMAILS only, read only
// Before orgScope on purpose: an MCP message only wraps a call that is then made to the API
// itself with the caller's key, and judged there in full (routes/mcp.js).
app.use('/api/mcp', createMcpRouter());
app.use('/api', orgScope);                       // every id below must belong to req.orgId
app.get('/api/screenshots/:runId/:filename', sendPicture);   // signed in, or a key of the run's workspace

app.use('/api/projects', projectRoutes);
app.use('/api/sessions', splitMergeRoutes);
app.use('/api/sessions', copyStepsRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api', runRoutes);
app.use('/api', runAiRoutes);                     // the AI summary of a run and the chat about it
app.use('/api', reportRoutes);
app.use('/api/jira', jiraRoutes);
app.use('/api/zephyr', zephyrRoutes);           // results to Zephyr; never its key                // Jira, as the person who asks sees it
app.use('/api', traceabilityRoutes);               // stories, test cases, bugs; the JUnit file of a run
app.use('/api/environments', environmentRoutes);
app.use('/api/datasets', datasetRoutes);
app.use('/api/saved-batches', savedBatchRoutes);
app.use('/api/dynamic-placeholders', dynamicPlaceholderRoutes);   // values a workspace defines once ({{CHECK_IN}})
app.use('/api/page-elements', pageElementRoutes);              // the selectors of a workspace in one place
app.use('/api/projects/:projectId/figma', figmaProxyRoutes);
app.use('/api', exportImportRoutes);
app.use('/api', codeImportRoutes);                // tests brought over from a codebase

// Error-handling middleware must come last. Without this, the cors() package's
// cb(new Error(...)) rejection falls through to Express's default handler,
// which dumps a full stack trace (internal file paths, library internals) to
// the client and to logs on every disallowed-origin request.
app.use((err, req, res, next) => {
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ ok: false, error: 'Not allowed by CORS' });
  }
  const unread = bodyError(err);
  if (unread) return res.status(unread.status).json({ ok: false, code: unread.code, error: unread.error });
  logger.error('unhandled route error', { reqId: req.id, path: req.originalUrl, error: err.message, stack: err.stack, orgId: req.orgId || null });
  res.status(500).json({ ok: false, error: 'Internal server error', reqId: req.id });
});
