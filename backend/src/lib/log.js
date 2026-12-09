// Structured JSON logging with request/org/run context, no dependencies. One line per
// event so log shippers (CloudWatch, Datadog, Loki) can index fields directly.
import { randomUUID } from 'crypto';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? 20;

export function log(level, msg, fields = {}) {
  if ((LEVELS[level] ?? 20) < threshold) return;
  const line = { ts: new Date().toISOString(), level, msg, ...fields };
  const out = JSON.stringify(line);
  if (level === 'error' || level === 'warn') process.stderr.write(out + '\n'); else process.stdout.write(out + '\n');
}

export const logger = {
  debug: (msg, f) => log('debug', msg, f),
  info: (msg, f) => log('info', msg, f),
  warn: (msg, f) => log('warn', msg, f),
  error: (msg, f) => log('error', msg, f),
};

// Express middleware: one access-log line per request with org/user/key context.
export function requestLogger({ skip = (req) => req.path === '/health' } = {}) {
  return (req, res, next) => {
    if (skip(req)) return next();
    const started = process.hrtime.bigint();
    req.id = req.headers['x-request-id'] || randomUUID();
    res.setHeader('X-Request-Id', req.id);
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      log(res.statusCode >= 500 ? 'error' : 'info', 'http', {
        reqId: req.id, method: req.method, path: req.originalUrl.split('?')[0].replace(/(\/auth\/(?:invitations|handoff)\/)[^/]+/, '$1…'), status: res.statusCode, ms: Math.round(ms),
        orgId: req.orgId || null, authType: req.auth?.type || null, userId: req.auth?.userId || null, keyId: req.auth?.keyId || null,
        ip: req.ip,
      });
    });
    next();
  };
}

// Optional error tracking: set SENTRY_DSN and add @sentry/node to the backend to enable.
export async function initErrorTracking() {
  if (!process.env.SENTRY_DSN) return null;
  try {
    const Sentry = await import('@sentry/node');
    Sentry.init({ dsn: process.env.SENTRY_DSN, environment: process.env.NODE_ENV || 'development', tracesSampleRate: 0 });
    logger.info('error tracking enabled', { provider: 'sentry' });
    return Sentry;
  } catch (err) {
    logger.warn('SENTRY_DSN set but @sentry/node is not installed', { error: err.message });
    return null;
  }
}

export function installProcessHandlers() {
  process.on('unhandledRejection', (reason) => logger.error('unhandledRejection', { error: reason?.message || String(reason), stack: reason?.stack }));
  process.on('uncaughtException', (err) => { logger.error('uncaughtException', { error: err.message, stack: err.stack }); process.exitCode = 1; });
}
