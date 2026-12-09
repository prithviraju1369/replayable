// Single sign-on (OpenID Connect) from the dashboard's side. Backend: routes/sso.js.
//
// A sign-in leaves this page for the organization's identity provider and comes back on
// /sso/complete with a one-time code. The page that starts it keeps a random value in this
// tab and sends only its hash along; the code is exchanged together with the value, so a
// code that reaches another browser (a link somebody was sent) signs nobody in.
import { apiFetch } from './api';
import type { AuthSession } from '../types';

const VERIFIER_KEY = 'al_sso_verifier';

const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Always through the dashboard's own origin (/api is served there in production and in
// development), so the browser cookie of the attempt comes back with the provider's answer.
export async function startSso({ email, org, next }: { email?: string; org?: string; next?: string }) {
  const verifier = b64u(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  const q = new URLSearchParams({ cc: challenge, next: next || `${window.location.pathname}${window.location.search}` });
  if (email) q.set('email', email.trim());
  if (org) q.set('org', org);
  window.location.assign(`/api/auth/sso/start?${q}`);
}

export async function completeSso(code: string) {
  const verifier = sessionStorage.getItem(VERIFIER_KEY) || '';
  sessionStorage.removeItem(VERIFIER_KEY);
  return apiFetch<AuthSession & { returnTo?: string }>('/auth/sso/exchange', { method: 'POST', body: JSON.stringify({ code, verifier }), auth: false });
}

// Only a path on this dashboard is ever followed after signing in.
export function safePath(value: string | null | undefined) {
  const s = String(value || '');
  return s.startsWith('/') && !s.startsWith('//') && !s.includes('\\') && !s.startsWith('/sso/') ? s : '/';
}

// What the backend's codes mean, in words. The address only ever carries a code.
const PROVIDER_SETUP = 'Ask an administrator of your workspace to check the single sign-on settings.';
export function ssoErrorText(code: string | null | undefined) {
  switch (code) {
    case 'SSO_NOT_AVAILABLE': return 'Single sign-on is not set up for this address. Check the address, or sign in another way.';
    case 'SSO_STATE_INVALID': return 'This sign-in attempt has expired, was already used, or was started in a different browser. Start again.';
    case 'SSO_CODE_INVALID': return 'This sign-in has expired or was already completed. Start again.';
    case 'SSO_EMAIL_DOMAIN': return 'Your identity provider signed in an address outside the email domains your workspace has verified here.';
    case 'SSO_EMAIL_UNVERIFIED': return 'Your identity provider says this email address is not verified.';
    case 'SSO_NO_EMAIL': return `Your identity provider did not send an email address. ${PROVIDER_SETUP}`;
    case 'SSO_PROVIDER_REFUSED': return 'The identity provider did not complete the sign-in.';
    case 'SSO_ISSUER_UNREACHABLE': case 'SSO_DISCOVERY_FAILED': case 'SSO_BAD_ISSUER': return `The identity provider could not be reached. ${PROVIDER_SETUP}`;
    case 'SSO_TOKEN_EXCHANGE': return `The identity provider refused the sign-in code: the client id or client secret is probably wrong. ${PROVIDER_SETUP}`;
    case 'SSO_TOKEN_AUDIENCE': return `The identity provider answered for a different application (client id). ${PROVIDER_SETUP}`;
    case 'SSO_TOKEN_ISSUER': return `The answer came from a different issuer than the one configured. ${PROVIDER_SETUP}`;
    case 'SSO_TOKEN_EXPIRED': case 'SSO_TOKEN_NONCE': case 'SSO_TOKEN_INVALID': return `The answer from the identity provider could not be verified. ${PROVIDER_SETUP}`;
    default: return 'Single sign-on did not complete. Try again.';
  }
}

export interface SsoDomain { id: string; domain: string; verified: boolean; verifiedAt: string | null; lastCheckedAt: string | null; recordType: string; recordName: string; recordValue: string }
export interface SsoSettings {
  configured: boolean; issuer: string | null; clientId: string | null; clientSecretLast4: string | null;
  requireSso: boolean; redirectUrl: string; scopes: string; domains: SsoDomain[];
  lastTest: { at: string; ok: boolean; error: string | null; email: string | null; current: boolean } | null;
  canRequire: boolean; cannotRequireReason: string | null;
  check?: { verified: boolean; found: boolean; reason: string | null };
}
const BASE = '/orgs/current/settings/sso';
export const fetchSsoSettings = () => apiFetch<SsoSettings>(BASE);
export const saveSsoProvider = (body: { issuer: string; clientId: string; clientSecret?: string }) => apiFetch<SsoSettings>(BASE, { method: 'PUT', body: JSON.stringify(body) });
export const removeSsoProvider = () => apiFetch<SsoSettings>(BASE, { method: 'DELETE' });
export const setSsoRequired = (require: boolean) => apiFetch<SsoSettings>(`${BASE}/require`, { method: 'PATCH', body: JSON.stringify({ require }) });
export const addSsoDomain = (domain: string) => apiFetch<SsoSettings>(`${BASE}/domains`, { method: 'POST', body: JSON.stringify({ domain }) });
export const checkSsoDomain = (id: string) => apiFetch<SsoSettings>(`${BASE}/domains/${id}/check`, { method: 'POST' });
export const removeSsoDomain = (id: string) => apiFetch<SsoSettings>(`${BASE}/domains/${id}`, { method: 'DELETE' });
export const startSsoTest = () => apiFetch<{ url: string }>(`${BASE}/test`, { method: 'POST' });
