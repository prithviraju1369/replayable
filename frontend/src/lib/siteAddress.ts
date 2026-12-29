// A site on the person's own computer or network has no https as a rule: "localhost:4500" as https is an error page.
const OWN_NETWORK = /^(localhost([:/]|$)|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^/:]+\.(local|test|localhost)([:/]|$))/i;
/** "example.com" → "https://example.com/"; null when it is not a web address. */
export function siteUrl(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `${OWN_NETWORK.test(s) ? 'http' : 'https'}://${s}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    return u.href;
  } catch { return null; }
}
