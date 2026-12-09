// What must be true of the configuration before this process serves real customers.
// `errors` stop the boot when NODE_ENV=production; `warnings` are logged. Pure, so the
// rules are tested and `npm run check:production` can be run against any env file.
import { accessMode } from './access.js';
export function productionCheck(env = process.env) {
  const errors = [], warnings = [];
  const has = (k) => !!(env[k] && String(env[k]).trim());
  const long = (k, n) => has(k) && String(env[k]).length >= n;
  const local = (v) => /localhost|127\.0\.0\.1|\[::1\]/i.test(String(v || ''));

  if (!has('DATABASE_URL')) errors.push('DATABASE_URL is not set');
  else if (/qa:qa@/.test(env.DATABASE_URL)) errors.push('DATABASE_URL still uses the development password (qa:qa)');
  if (!long('SECRET_ENCRYPTION_KEY', 32)) errors.push('SECRET_ENCRYPTION_KEY must be at least 32 characters (openssl rand -hex 32)');
  if (!long('AUTH_JWT_SECRET', 32)) errors.push('AUTH_JWT_SECRET must be set, at least 32 characters, and its own value');
  else if (env.AUTH_JWT_SECRET === env.SECRET_ENCRYPTION_KEY) errors.push('AUTH_JWT_SECRET must differ from SECRET_ENCRYPTION_KEY');
  if (!long('RUNNER_KEY', 32)) errors.push('RUNNER_KEY must be at least 32 characters: it leases every organization\'s jobs');
  for (const k of ['QA_DASHBOARD_KEY', 'QA_CI_KEY']) if (has(k)) warnings.push(`${k} is set: a legacy key that acts as owner of the default organization. Remove it unless something still uses it.`);

  if (!has('DASHBOARD_URL') || local(env.DASHBOARD_URL)) errors.push('DASHBOARD_URL must be the public dashboard address (invitation and sign-in links are built from it)');
  else if (!/^https:\/\//.test(env.DASHBOARD_URL)) errors.push('DASHBOARD_URL must be https');
  if (!has('ALLOWED_ORIGINS')) errors.push('ALLOWED_ORIGINS must list the dashboard origin');
  else if (String(env.ALLOWED_ORIGINS).split(',').some(local)) warnings.push('ALLOWED_ORIGINS still lists localhost');
  if (!has('TRUST_PROXY')) warnings.push('TRUST_PROXY is not set: behind a load balancer or nginx every client shares one rate-limit bucket (set it to the number of proxies, usually 1)');

  if (!has('STAFF_EMAILS')) warnings.push('STAFF_EMAILS is not set: nobody can open the admin page');
  if (accessMode({ ...env, NODE_ENV: 'production' }) === 'open') warnings.push('ACCESS_MODE=open: anybody who signs up can use the service without approval');
  else if (!has('STAFF_EMAILS')) errors.push('The service is invite only and STAFF_EMAILS is not set: nobody could let anybody in');

  // Mail: verification, password reset and invitations all depend on it.
  const mail = (env.EMAIL_PROVIDER || '').toLowerCase() === 'log' ? null : (has('RESEND_API_KEY') ? 'resend' : has('POSTMARK_SERVER_TOKEN') ? 'postmark' : null);
  if (!mail) {
    if (String(env.EMAIL_VERIFICATION || '').toLowerCase() === 'off') warnings.push('No mail provider (EMAIL_VERIFICATION=off): nobody can reset a forgotten password, addresses are not confirmed and invitations are not delivered. Acceptable for a closed beta only.');
    else errors.push('No mail provider is configured (RESEND_API_KEY or POSTMARK_SERVER_TOKEN): no password reset, no email confirmation, no invitation emails. Set EMAIL_VERIFICATION=off to start a closed beta without it.');
  } else {
    if (!has('SUPPORT_EMAIL')) warnings.push('SUPPORT_EMAIL is not set: support requests are stored but nobody is emailed about them');
    if (!has('EMAIL_FROM') || /@localhost/.test(env.EMAIL_FROM)) errors.push('EMAIL_FROM must be a sender on a domain you have verified with the mail provider, e.g. "Replayable <no-reply@yourdomain.com>"');
    if (String(env.EMAIL_VERIFICATION || '').toLowerCase() === 'off') warnings.push('EMAIL_VERIFICATION=off although a mail provider is configured: addresses are not confirmed');
  }
  // Single sign-on needs no setting of its own: each organization brings its provider.
  if (env.SSO_ALLOW_INSECURE_ISSUER === 'true') warnings.push('SSO_ALLOW_INSECURE_ISSUER=true is ignored in production (identity providers must be https and public); remove it');
  if (has('SSO_CALLBACK_URL') && !/^https:\/\//.test(env.SSO_CALLBACK_URL)) errors.push('SSO_CALLBACK_URL must be https (or unset: it defaults to DASHBOARD_URL + /api/auth/sso/callback)');
  if (!has('S3_BUCKET')) warnings.push('S3_BUCKET is not set: cloud evidence is written to this machine\'s disk and lost with it');
  // Warnings, never a reason to stay down: without both, Jira is simply off.
  if (has('JIRA_CLIENT_ID') !== has('JIRA_CLIENT_SECRET')) warnings.push('JIRA_CLIENT_ID and JIRA_CLIENT_SECRET belong together: with one of them Jira stays off');
  if (has('JIRA_TEST_SERVER')) warnings.push('JIRA_TEST_SERVER is for tests on a developer\'s computer only; it is ignored here');
  if (!has('SENTRY_DSN')) warnings.push('SENTRY_DSN is not set: errors are only in the process log');
  if (has('BACKEND_URL') && local(env.BACKEND_URL) && env.EGRESS_GUARD === 'on') warnings.push('BACKEND_URL is a local address and the runner egress guard is on: only the runner process itself (not the browser) talks to it, which is fine');
  return { ok: errors.length === 0, errors, warnings };
}
