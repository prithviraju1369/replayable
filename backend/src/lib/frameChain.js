// A step recorded inside an iframe says where: `frame_chain` (migration 080), the frames
// from the top page down to the one holding the element. Each hop:
//   { selectors: string[] (≤7, the chain that finds the <iframe> in its parent document),
//     url: string|null (the frame's address when recorded: the fallback identity),
//     name: string|null (the frame's name attribute, for the reader) }
// Whatever a recorder sends is rebuilt from these declared fields; anything else is dropped.
const MAX_HOPS = 6;
const MAX_SELECTORS = 7;
const MAX_SELECTOR_LEN = 2000;
const MAX_URL_LEN = 2000;
const MAX_NAME_LEN = 200;

export function sanitizeFrameChain(value) {
  let chain = value;
  if (typeof chain === 'string') { try { chain = JSON.parse(chain); } catch { return null; } }
  if (!Array.isArray(chain) || chain.length === 0 || chain.length > MAX_HOPS) return null;
  const out = [];
  for (const hop of chain) {
    if (!hop || typeof hop !== 'object') return null;
    const selectors = (Array.isArray(hop.selectors) ? hop.selectors : [])
      .filter(s => typeof s === 'string' && s.trim() && s.length <= MAX_SELECTOR_LEN).slice(0, MAX_SELECTORS);
    const url = typeof hop.url === 'string' && hop.url && hop.url.length <= MAX_URL_LEN ? hop.url : null;
    // A hop nothing can find is not a place: the whole chain is refused rather than
    // storing a step that would replay on the wrong document.
    if (selectors.length === 0 && !url) return null;
    const name = typeof hop.name === 'string' && hop.name ? hop.name.slice(0, MAX_NAME_LEN) : null;
    out.push({ selectors, url, name });
  }
  return out;
}

// The size of the page area a test was recorded at. Whole pixels within what a browser
// window can be; anything else is "not known".
export function sanitizeViewport(value) {
  if (!value || typeof value !== 'object') return null;
  const width = Math.round(Number(value.width)), height = Math.round(Number(value.height));
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (width < 200 || width > 7680 || height < 150 || height > 4320) return null;
  return { width, height };
}
