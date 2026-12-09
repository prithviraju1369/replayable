export function requireRunnerAuth(req, res, next) {
  const expected = process.env.RUNNER_KEY;
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (expected && token === expected) return next();
  return res.status(401).json({ ok: false, error: 'Unauthorized' });
}
