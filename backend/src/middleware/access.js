// Invite only (services/accessService.js): the one gate every credential passes, right after
// it has been recognised. `req.auth.access` is read from the database on every request: a
// session, an API or worker key, a connected app or a cut-down session of somebody who is not
// let in does nothing, however it was come by and whatever it was good for yesterday.
import { inviteOnly } from '../lib/access.js';
import { settle } from '../services/accessService.js';
import { emailConfig } from '../services/emailService.js';

export const deps = { settle: (...a) => settle(...a), inviteOnly: () => inviteOnly(), verification: () => emailConfig().verification };

// What a person who waits may do: see who they are, and say what they want it for.
const WAITING_MAY = [['GET', /^\/auth\/me$/], ['PUT', /^\/auth\/access-note$/], ['POST', /^\/auth\/verify-email\/resend$/]];
const WORDS = {
  pending: 'Your account is waiting for approval. We email you as soon as you can start.',
  declined: 'This account does not have access to Replayable. Ask the person who runs this server if you think that is a mistake.',
};

export async function requireAccess(req, res, next) {
  try {
    const auth = req.auth;
    // Our own machines (the runner key) and the operator's keys are nobody's account.
    // Open (the default): everybody is in except a person an administrator removed.
    if ((!deps.inviteOnly() && auth?.access !== 'declined') || auth?.type === 'system' || auth?.type === 'legacy' || auth?.access === 'approved') return next();
    // An address nobody has confirmed asks for nothing yet: requireVerifiedEmail, just before
    // this, has let through only the two things such a person may do.
    if (auth?.type === 'user' && auth.emailVerified === false && deps.verification() === 'required') return next();
    const person = auth?.type === 'user' && !auth.scope ? auth.userId : null;
    const access = person ? await deps.settle(person) : auth?.access === 'declined' ? 'declined' : 'pending';
    if (access === 'approved') return next();
    req.access = access;
    if (person && WAITING_MAY.some(([m, re]) => m === req.method && re.test(req.path))) return next();
    return res.status(403).json({ ok: false, code: 'ACCESS_REQUIRED', access, error: WORDS[access] || WORDS.pending });
  } catch (err) {
    console.error('access check failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not check access' });
  }
}
