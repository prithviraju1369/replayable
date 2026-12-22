// Recognise bot-protection block pages so a run says "the site refused the automated
// browser" instead of "element not found" twelve times. Detection is deliberately narrow:
// vendor signatures only, never a guess from a bare 403.
// Akamai's reference number: "18.547c4117.1794367708.25cc3b70" (edge, host, time, id).
const AKAMAI_REF = /\b\d{1,3}\.[0-9a-f]{6,8}\.\d{9,10}\.[0-9a-f]{6,10}\b/i;
const PRESS_HOLD = /press\s*(&|and)\s*hold/i;

// `m` are DOM markers read by probeBlockPage (challenge widgets live in iframes and
// scripts, not in the page text): pxCaptcha, dataDomeFrame, cfChallenge, turnstile.
const VENDORS = [
  {
    vendor: 'Akamai Bot Manager',
    match: ({ title, text, short }) => (/access denied/i.test(title) && (/errors\.edgesuite\.net|Reference #\s*[0-9a-f.]+/i.test(text) || /you don't have permission to access/i.test(text)))
      // Branded refusal pages keep Akamai's reference number: "Reference Error: 18.54…".
      || (short && AKAMAI_REF.test(text) && /(unable to give you access|access denied|security (issue|system)|blocked|permission)/i.test(text)),
    reference: ({ text }) => text.match(/Reference #\s*([0-9a-f.]+)/i)?.[1] || text.match(AKAMAI_REF)?.[0] || null,
  },
  {
    vendor: 'Cloudflare',
    match: ({ title, text, m }) => /attention required!?\s*\|\s*cloudflare|just a moment/i.test(title) || /cloudflare ray id|cf-chl|checking (if the site connection is secure|your browser)/i.test(text)
      || m.cfChallenge
      // A page that is nothing but a Turnstile widget is a gate; the same widget on a
      // login form is part of the application and not a block.
      || (m.turnstile && text.trim().length < 200),
    reference: ({ text }) => text.match(/Ray ID:?\s*([0-9a-f]+)/i)?.[1] || null,
  },
  {
    vendor: 'PerimeterX / HUMAN',
    // Either the full-page notice (the phrase is in the title on current pages) or the
    // "press & hold" challenge laid over a page that otherwise loaded.
    match: ({ title, text, m }) => (/access to this page has been denied/i.test(`${title} ${text}`) && (/px-?captcha|perimeterx|human security|_pxhd/i.test(text) || PRESS_HOLD.test(text) || m.pxCaptcha))
      || m.pxCaptcha
      || (PRESS_HOLD.test(text) && /(robot or human|confirm you are (a )?human|not a bot|human challenge)/i.test(text)),
    reference: ({ text }) => text.match(/Reference ID:?\s*([0-9a-f-]+)/i)?.[1] || null,
    anyLength: true,
  },
  {
    vendor: 'Imperva / Incapsula',
    match: ({ text }) => /incapsula incident id/i.test(text) || /request unsuccessful\.?\s*incapsula/i.test(text),
    reference: ({ text }) => text.match(/incident id:?\s*([0-9-]+)/i)?.[1] || null,
  },
  {
    vendor: 'DataDome',
    match: ({ text, html, m, short }) => (short && /datadome/i.test(text) && /blocked|captcha|verify|unusual/i.test(text)) || /captcha-delivery\.com|geo\.captcha-delivery/i.test(html || '') || m.dataDomeFrame,
    reference: () => null,
    anyLength: true,
  },
];

// Pure: { title, text, html?, url?, markers? } → { vendor, reference, url } | null.
export function detectBlockPage({ title = '', text = '', html = '', url = null, markers = null }) {
  const full = String(text || '');
  const m = markers && typeof markers === 'object' ? markers : {};
  // A real page is long; block pages are short notices. Rules that read the text only
  // apply to short pages, so a help article that mentions these vendors does not match.
  // Rules marked anyLength rest on a challenge widget or its exact wording and also catch
  // a challenge laid over a page that otherwise loaded.
  const short = full.length <= 6000;
  const input = { title: String(title || ''), text: full.slice(0, 20000), html: String(html || '').slice(0, 50000), m, short };
  for (const v of VENDORS) {
    if (!short && !v.anyLength) continue;
    // On a long page only the widget and wording rules may fire, never the html scan.
    if (v.match(short ? input : { ...input, html: '' })) return { vendor: v.vendor, reference: v.reference(input), url };
  }
  return null;
}

// Challenge widgets the page text does not show.
function readMarkers() {
  const has = (sel) => { try { return !!document.querySelector(sel); } catch { return false; } };
  return {
    pxCaptcha: has('#px-captcha, #px-captcha-wrapper, .px-captcha-container, iframe[title*="Human verification" i]'),
    dataDomeFrame: has('iframe[src*="captcha-delivery.com"]'),
    cfChallenge: has('#challenge-form, #challenge-stage, #cf-challenge-running, #challenge-error-text'),
    turnstile: has('.cf-turnstile, script[src*="challenges.cloudflare.com/turnstile"], iframe[src*="challenges.cloudflare.com"]'),
  };
}

async function readPage(page) {
  const [title, text, markers, url] = await Promise.all([
    page.title().catch(() => ''),
    page.evaluate(() => (document.body?.innerText || '').slice(0, 20000)).catch(() => ''),
    page.evaluate(readMarkers).catch(() => ({})),
    Promise.resolve(page.url()),
  ]);
  return { title, text, markers, url };
}

// Read what the browser is showing and run the detection. Cheap enough to call after
// every navigation and after any failed step. `settle`: after a navigation, a page that
// came back almost empty is read a second time a moment later, because the challenge
// (DataDome's captcha frame, a Turnstile gate) is inserted by a script after load.
export async function probeBlockPage(page, { settle = false, settleMs = 1500 } = {}) {
  try {
    let seen = await readPage(page);
    let hit = detectBlockPage(seen);
    if (hit) return hit;
    if (settle && seen.text.trim().length < 200 && typeof page.waitForTimeout === 'function') {
      await page.waitForTimeout(settleMs).catch(() => {});
      seen = await readPage(page);
      hit = detectBlockPage(seen);
      if (hit) return hit;
    }
    // DataDome and some challenge pages carry their signature in scripts, not text.
    if (seen.text.length < 1500) {
      const html = await page.content().catch(() => '');
      return detectBlockPage({ ...seen, html });
    }
    return null;
  } catch { return null; }
}

export function blockedMessage(block, { atStep = null } = {}) {
  const ref = block.reference ? ` (reference ${block.reference})` : '';
  const where = atStep ? ` at step ${atStep}` : '';
  return `The site blocked the automated browser${where}: ${block.vendor}${ref}. ` +
    'The page is an access-denied notice, so nothing the test looks for exists on it. ' +
    'Run this test in your own browser with the Replayable Recorder extension, or add the bypass header ' +
    "the site's security team issues as a request header on the environment.";
}

// The browser's own sign-in box (HTTP 401). Akamai answers it with the same "Access Denied" page as a
// refusal, so the page alone reads as bot protection (seen 2026-12-22 on a customer's test site).
// `sent`: the run had a name and password for it, and the site did not take them.
export function signInMessage({ sent = false } = {}) {
  return sent
    ? 'This site did not accept the name and password the test sent for its sign-in box (it answered 401). Check them: the Authorization header of the environment (Environments → the environment → Advanced → Request headers), or “A site behind a sign-in box” where the run was started.'
    : 'This site asks for a name and password before it shows the page (it answered 401), and the test has none for it. For every run: Environments → the environment → Advanced → Request headers, a header named Authorization with the value “Basic ” and name:password in Base64. For one run: “A site behind a sign-in box” in “Configure and run…”.';
}
export const signInNotAttempted = (atStep) => `Not attempted: the site asked for a name and password at step ${atStep}.`;

export function notAttemptedMessage(block, atStep) {
  return `Not attempted: the site blocked the automated browser at step ${atStep} (${block.vendor}).`;
}
