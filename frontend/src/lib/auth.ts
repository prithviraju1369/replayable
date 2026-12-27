// Auth API surface for the dashboard. Tokens are user JWTs from /api/auth/* or an
// organization API key pasted as a fallback; either goes in the Authorization header.
import { apiFetch, setAuthToken, clearAuthToken, getAuthToken } from './api';
import type { AuthSession, Member, Invitation, ApiKey, Org } from '../types';
import { desktop } from './desktop';
import { cameFrom } from './cameFrom';

export const fetchAuthConfig = () => apiFetch<{ cloudEgress?: string[]; emailVerification?: 'required' | 'optional' | 'off'; sso?: boolean; access?: 'invite' | 'open' }>('/auth/config', { auth: false });
export const requestPasswordReset = (email: string) => apiFetch<{ message: string }>('/auth/password/forgot', { method: 'POST', body: JSON.stringify({ email }), auth: false });
export const resetPassword = (token: string, password: string) => apiFetch<{ email: string }>('/auth/password/reset', { method: 'POST', body: JSON.stringify({ token, password }), auth: false });
export const verifyEmail = (token: string) => apiFetch<{ email: string; already?: boolean }>('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }), auth: false });
export const resendVerification = () => apiFetch<{ sent: boolean; throttled?: boolean; alreadyVerified?: boolean }>('/auth/verify-email/resend', { method: 'POST' });
export const register = (body: { email: string; password: string; name?: string; orgName?: string }) =>
  apiFetch<AuthSession>('/auth/register', { method: 'POST', body: JSON.stringify({ ...body, source: cameFrom() }), auth: false });
export const login = (body: { email: string; password: string }) =>
  apiFetch<AuthSession>('/auth/login', { method: 'POST', body: JSON.stringify(body), auth: false });
export const fetchMe = () => apiFetch<AuthSession & { type: string; staff?: boolean; access?: 'pending' | 'declined'; accessNote?: string | null; accessHeard?: { from: string; detail: string | null } | null }>('/auth/me');
// A person about their own account (review round three, D5): their name, their password, and asking for the account to be deleted.
export const updateProfile = (name: string) => apiFetch<{ user: AuthSession['user'] }>('/auth/profile', { method: 'PUT', body: JSON.stringify({ name }) });
/** Answers with a new session for this browser; every other session of the person is over. */
export const changePassword = (currentPassword: string, newPassword: string) => apiFetch<AuthSession>('/auth/password/change', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
/** A request to support. Nothing is deleted by the app. `already`: a request was open, so nothing new was sent. */
export const requestAccountDeletion = (reason: string) => apiFetch<{ id: string; already: boolean; requestedAt?: string }>('/auth/account/deletion-request', { method: 'POST', body: JSON.stringify({ reason }) });
/** The person's own open deletion request, or null: what Settings shows in place of the form, also after a reload. */
export const fetchAccountDeletionRequest = () => apiFetch<{ request: { id: string; requestedAt: string } | null }>('/auth/account/deletion-request').then(d => d.request);
/** Takes the open request back: support gets a second message and the audit log an entry. */
export const withdrawAccountDeletion = () => apiFetch<{ withdrawn: boolean; id: string }>('/auth/account/deletion-request/withdraw', { method: 'POST' });
export const switchOrg = (orgId: string) => apiFetch<AuthSession>('/auth/switch-org', { method: 'POST', body: JSON.stringify({ orgId }) });

export const previewInvitation = (token: string) =>
  apiFetch<{ invitation: { email: string; role: string; orgName: string; hasAccount?: boolean } }>(`/auth/invitations/${token}`, { auth: false });
export const acceptInvitation = (token: string, body: { password?: string; name?: string }) =>
  apiFetch<AuthSession>(`/auth/invitations/${token}/accept`, { method: 'POST', body: JSON.stringify(body), auth: false });
export const joinInvitation = (token: string) => apiFetch<AuthSession>(`/auth/invitations/${token}/join`, { method: 'POST' });

export const createOrg = (name: string) => apiFetch<{ org: Org }>('/orgs', { method: 'POST', body: JSON.stringify({ name }) });
export const renameOrg = (name: string) => apiFetch<{ org: Org }>('/orgs/current', { method: 'PATCH', body: JSON.stringify({ name }) });
export const fetchMembers = () => apiFetch<{ members: Member[] }>('/orgs/current/members');
export const setMemberRole = (userId: string, role: string) =>
  apiFetch(`/orgs/current/members/${userId}`, { method: 'PATCH', body: JSON.stringify({ role }) });
export const removeMember = (userId: string) => apiFetch(`/orgs/current/members/${userId}`, { method: 'DELETE' });
export const fetchInvitations = () => apiFetch<{ invitations: Invitation[] }>('/orgs/current/invitations');
// `replaced`: an invitation for this address was already open and this one took its place.
// `delivery`: 'sent' (emailed), 'logged' (this server sends no email) or 'failed' (the email was refused).
export const createInvitation = (email: string, role: string) =>
  apiFetch<{ invitation: Invitation; token?: string; acceptUrl?: string; emailed?: boolean; replaced?: boolean; delivery?: 'sent' | 'logged' | 'failed' }>('/orgs/current/invitations', { method: 'POST', body: JSON.stringify({ email, role }) });

// A role as people read it, and what it may do (one wording: Settings, the invitation page).
export const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member (editor)', viewer: 'Viewer (read-only, free)' };
export const roleLabel = (r: string | null | undefined) => (r ? ROLE_LABEL[r] || r.charAt(0).toUpperCase() + r.slice(1) : '');
export const ROLE_MAY: Record<string, string> = {
  owner: 'An owner can do everything, and decides who else is an owner.',
  admin: 'An admin can record, change and run tests, and also manages people and keys.',
  member: 'A member can record, change and run tests.',
  viewer: 'A viewer can look at everything and changes nothing.',
};
export const revokeInvitation = (id: string) => apiFetch(`/orgs/current/invitations/${id}`, { method: 'DELETE' });
export const fetchApiKeys = () => apiFetch<{ keys: ApiKey[] }>('/orgs/current/api-keys');
export const createApiKey = (name: string, kind: string) =>
  apiFetch<{ key: ApiKey; token: string }>('/orgs/current/api-keys', { method: 'POST', body: JSON.stringify({ name, kind }) });
export const revokeApiKey = (id: string) => apiFetch(`/orgs/current/api-keys/${id}`, { method: 'DELETE' });

export function storeSession(session: AuthSession) {
  setAuthToken(session.token);
}

export async function signOut() {
  clearAuthToken();
  // Inside the desktop app the session also lives in the app (it runs the worker with it);
  // tell it before reloading, or the next load would be handed the old token back.
  try { await desktop()?.signOut(); } catch { /* the preload's unload report is the fallback */ }
  window.location.href = '/';
}

export function hasToken() {
  return !!getAuthToken();
}
