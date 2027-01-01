// Where the practice shop is. It has an address of its own (http://localhost:4400/demo; `npm run
// dev` and docker-compose.yml start it), because the recorder never records the dashboard's own
// address, and a test that starts with a clean browser must not touch the dashboard's sign-in.
//
//   PRACTICE_SHOP_URL   the address people open, for example http://qa.example.com:4400
//
// Without it: http://localhost:4400 while the dashboard is on localhost too; on any other server
// nothing is known, and /demo is served by this process, to look at.
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The shop's origin, or null when this process shows it itself. */
export function shopOrigin(env = process.env) {
  const at = (url) => { try { const u = new URL(String(url)); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; } };
  const set = at(env.PRACTICE_SHOP_URL);
  if (set) return set.origin;
  const dashboard = at(env.DASHBOARD_URL || 'http://localhost:3000');
  return dashboard && LOCAL.has(dashboard.hostname) ? 'http://localhost:4400' : null;
}

/** The address a request for `/demo…` is sent on to, or null. `url`: path and query as asked. */
export function shopAddress(url, env = process.env) {
  const origin = shopOrigin(env);
  if (!origin || !/^\/demo(?:[/?]|$)/.test(String(url))) return null;
  return origin + String(url);
}
