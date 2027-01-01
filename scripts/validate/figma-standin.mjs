// A stand-in for Figma's file API, for trying design checks end to end without a Figma
// token: start it, and start the server and the engine with FIGMA_API_URL pointing at it.
//
//   node scripts/validate/figma-standin.mjs            # http://127.0.0.1:4410
//   FIGMA_API_URL=http://127.0.0.1:4410 npm run dev
//
// It serves the design of the practice shop's Products page (site/demo) as it stands in
// the real Figma file (the header, the title, the
// result count and the first two product cards of the 1440 and the 390 frame; values only,
// no pictures). Two files:
//   SHOP_FILE    the design as it is: the page was built to it, so little differs
//   DRIFT_FILE   the same with three values changed (button colour, price size, card
//                corners), so a run has differences to report
// The token it accepts is TOKEN; any other is "Invalid token", as Figma answers. Every
// request is printed, and GET /_requests returns them, so a test can count the reads.
import http from 'node:http';

export const PORT = Number(process.env.FIGMA_STANDIN_PORT || 4410);
export const TOKEN = 'figd_standin_practice_shop_token';
export const SHOP_FILE = 'PracticeShopDesign00001';
export const DRIFT_FILE = 'DriftPracticeShop000001';

// [id, name, type (F frame, T text), width, height, { f fills, s strokes, sw stroke weight,
//  r radius, l [direction, padLeft, padRight, padTop, padBottom, gap], z sizing (FF, FH,
//  HH), t [characters, family, weight, size, lineHeightPx | 'auto', letterSpacing, align] }, children]
const text = (id, name, w, h, colour, chars, weight, size, lh, align = 'L', z = 'HH', ls = 0) => [id, name, 'T', w, h, { f: [colour], z, t: [chars, 'Inter', weight, size, lh, ls, align] }];
const card = (ids, frameW, innerW, title, price, cardH) => [ids[0], `Product card · ${title}`, 'F', frameW, cardH, { f: ['ffffff'], s: ['e5e7eb'], sw: 1, r: 12, l: ['V', 24, 24, 24, 24, 8], z: 'FF' }, [
  text(ids[1], 'Product name', innerW, 24, '111827', title, 700, 16, 24, 'L', 'FH'),
  text(ids[2], 'Price', innerW, 27, '111827', price, 700, 18, 27, 'L', 'FH'),
  [ids[3], 'Primary button · Add to basket', 'F', innerW, 44, { f: ['4f46e5'], r: 8, l: ['H', 20, 20, 12, 12, 0], z: 'FF' }, [text(ids[4], 'Add to basket', 101, 18, 'ffffff', 'Add to basket', 600, 15, 18, 'C')]],
]];
const logo = (ids) => [ids[0], 'Logo', 'F', 217.42, 26, { l: ['H', 0, 0, 0, 0, 8], z: 'FF' }, [
  [ids[1], 'Logo mark', 'F', 26, 26, { f: ['4f46e5'], r: 7, l: ['H', 0, 0, 0, 0, 0], z: 'FF' }, [text(ids[2], 'A', 11, 21, 'ffffff', 'A', 700, 14, 21)]],
  text(ids[3], 'Practice shop', 101, 23, '111827', 'Practice shop', 700, 15, 22.5),
  text(ids[4], 'Byline', 76, 18, '575e6b', 'by Replayable', 500, 12, 18),
]];
const link = (ids, label, w, colour = '4b5563', fill = null) => [ids[0], `Link · ${label}`, 'F', w, 36.5, { ...(fill ? { f: [fill] } : {}), r: 6, l: ['V', 10, 10, 7, 7, 0], z: 'FF' }, [text(ids[1], label, w - 20, 23, colour, label, 400, 15, 22.5)]];

const DESKTOP = ['3:2', 'Products · Desktop 1440', 'F', 1440, 1320, { f: ['f9fafb'], l: ['V', 0, 0, 0, 0, 0], z: 'FF' }, [
  ['3:3', 'Header', 'F', 1440, 57.5, { f: ['ffffff'], s: ['e5e7eb'], sw: 1, l: ['V', 0, 0, 0, 0, 0], z: 'FF' }, [
    ['3:4', 'Header bar', 'F', 1120, 56.5, { l: ['H', 20, 20, 10, 10, 18], z: 'FF' }, [
      logo(['3:5', '3:6', '3:7', '3:8', '3:9']),
      ['3:10', 'Navigation', 'F', 844.58, 36.5, { l: ['H', 0, 0, 0, 0, 4], z: 'FF' }, [link(['3:11', '3:12'], 'Shop', 56.69, '4f46e5', 'eef2ff'), link(['3:13', '3:14'], 'My orders', 92.17), link(['3:15', '3:16'], 'Contact', 75.7), link(['3:21', '3:22'], 'Basket', 67.7)]],
    ]],
  ]],
  ['3:25', 'Page content', 'F', 1120, 1205.75, { z: 'FF' }, [
    ['3:26', 'Title row', 'F', 1080, 38.5, { z: 'FF' }, [text('3:27', 'Heading · Products', 116, 33, '111827', 'Products', 700, 26, 32.5, 'L', 'FF')]],
    text('3:50', 'Result count', 1080, 23, '4b5563', 'Showing 6 of 6 products', 400, 15, 22.5, 'L', 'FF'),
    ['3:51', 'Product grid', 'F', 1080, 871.76, { l: ['H', 0, 0, 0, 0, 18], z: 'FH' }, [
      card(['3:52', '3:58', '3:62', '3:63', '3:64'], 256.5, 206.5, 'Canvas backpack', '$129.00', 437.38),
      card(['3:65', '3:70', '3:74', '3:75', '3:76'], 256.5, 206.5, 'Ceramic mug', '$15.99', 437.38),
    ]],
  ]],
]];
const MOBILE = ['1:2', 'Products · Mobile 390', 'F', 390, 3535, { f: ['f9fafb'], l: ['V', 0, 0, 0, 0, 0], z: 'FF' }, [
  ['1:3', 'Header', 'F', 390, 53.8, { f: ['ffffff'], s: ['e5e7eb'], sw: 1, l: ['V', 0, 0, 0, 0, 0], z: 'FF' }, [
    ['1:4', 'Header bar', 'F', 390, 52.8, { l: ['H', 20, 20, 10, 10, 0], z: 'FF' }, [
      logo(['1:5', '1:6', '1:7', '1:8', '1:9']),
      ['1:10', 'Menu button', 'F', 64.34, 32.8, { f: ['ffffff'], s: ['e5e7eb'], sw: 1, r: 8, l: ['H', 12, 12, 7, 7, 0], z: 'FF' }, [text('1:11', 'Menu', 39, 17, '111827', 'Menu', 600, 14, 16.8, 'C')]],
    ]],
  ]],
  ['1:12', 'Page content', 'F', 390, 3386, { z: 'FF' }, [
    ['1:13', 'Title row', 'F', 350, 38.5, { z: 'FF' }, [text('1:14', 'Heading · Products', 116, 33, '111827', 'Products', 700, 26, 32.5, 'L', 'FF')]],
    text('1:37', 'Result count', 350, 23, '4b5563', 'Showing 6 of 6 products', 400, 15, 22.5, 'L', 'FF'),
    ['1:38', 'Product grid', 'F', 350, 2925, { l: ['V', 0, 0, 0, 0, 18], z: 'FF' }, [
      card(['1:39', '1:45', '1:49', '1:50', '1:51'], 350, 300, 'Canvas backpack', '$129.00', 486.5),
      card(['1:52', '1:57', '1:61', '1:62', '1:63'], 350, 300, 'Ceramic mug', '$15.99', 486.5),
    ]],
  ]],
]];

// What the drifted file changes: [name of the design, the packed property, the new value].
const DRIFT = [['Primary button · Add to basket', 'f', ['4338ca']], ['Price', 'size', 20], ['Product card · Canvas backpack', 'r', 16], ['Product card · Ceramic mug', 'r', 16]];

const paint = (hex) => ({ blendMode: 'NORMAL', type: 'SOLID', color: { r: parseInt(hex.slice(0, 2), 16) / 255, g: parseInt(hex.slice(2, 4), 16) / 255, b: parseInt(hex.slice(4, 6), 16) / 255, a: 1 } });
const SIZING = { F: 'FIXED', H: 'HUG', L: 'FILL' };
// A packed node in the shape of Figma's REST API (GET /v1/files/:key/nodes).
function rest([id, name, type, width, height, p = {}, children = []], drift) {
  const props = { ...p };
  let size = props.t?.[3];
  if (drift) for (const [n, key, value] of DRIFT) if (n === name) { if (key === 'size') size = value; else props[key] = value; }
  const node = {
    id, name, type: type === 'T' ? 'TEXT' : 'FRAME', scrollBehavior: 'SCROLLS', blendMode: 'PASS_THROUGH',
    absoluteBoundingBox: { x: 0, y: 0, width, height }, absoluteRenderBounds: { x: 0, y: 0, width, height },
    constraints: { vertical: 'TOP', horizontal: 'LEFT' },
    fills: (props.f || []).map(paint), strokes: (props.s || []).map(paint),
    ...(props.s ? { strokeWeight: props.sw, strokeAlign: 'INSIDE' } : {}),
    ...(props.r ? { cornerRadius: props.r, cornerSmoothing: 0 } : {}),
    ...(props.l ? { layoutMode: props.l[0] === 'H' ? 'HORIZONTAL' : 'VERTICAL', paddingLeft: props.l[1], paddingRight: props.l[2], paddingTop: props.l[3], paddingBottom: props.l[4], itemSpacing: props.l[5] } : {}),
    ...(props.z ? { layoutSizingHorizontal: SIZING[props.z[0]], layoutSizingVertical: SIZING[props.z[1]] } : {}),
    effects: [],
  };
  if (type === 'T') {
    const [characters, fontFamily, fontWeight, , lineHeight, letterSpacing, align] = props.t;
    node.characters = characters;
    node.style = {
      fontFamily, fontPostScriptName: null, fontWeight, fontSize: size, textAutoResize: 'WIDTH_AND_HEIGHT',
      textAlignHorizontal: { L: 'LEFT', C: 'CENTER', R: 'RIGHT' }[align], textAlignVertical: 'TOP', letterSpacing,
      ...(lineHeight === 'auto' ? { lineHeightPx: size * 1.21, lineHeightPercent: 100, lineHeightUnit: 'INTRINSIC_%' } : { lineHeightPx: lineHeight, lineHeightPercent: 100, lineHeightUnit: 'PIXELS' }),
    };
  } else node.clipsContent = false;
  node.children = children.map(c => rest(c, drift));
  if (type === 'T') delete node.children;
  return node;
}
// Figma cuts an answer at `depth` levels below what was asked for; what is deeper is left out.
function cut(node, depth) {
  if (!node.children) return node;
  if (depth <= 0) { const { children, ...rest } = node; return rest; }
  return { ...node, children: node.children.map(c => cut(c, depth - 1)) };
}
function fileOf(key) {
  if (key !== SHOP_FILE && key !== DRIFT_FILE) return null;
  const drift = key === DRIFT_FILE;
  const page = { id: '0:1', name: 'Products page', type: 'CANVAS', backgroundColor: { r: 0.96, g: 0.96, b: 0.96, a: 1 }, children: [rest(DESKTOP, drift), rest(MOBILE, drift)] };
  const byId = new Map();
  (function walk(n) { byId.set(n.id, n); (n.children || []).forEach(walk); })(page);
  return { name: drift ? 'Practice shop (drifted)' : 'Practice shop', document: { id: '0:0', name: 'Document', type: 'DOCUMENT', children: [page] }, byId };
}

export const requests = [];
export function createStandin() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://figma.standin');
    const send = (status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
    if (url.pathname === '/_requests') return send(200, requests);
    if (url.pathname === '/_reset') { requests.length = 0; return send(200, { ok: true }); }
    const token = req.headers['x-figma-token'];
    requests.push({ at: Date.now(), path: url.pathname + url.search, token: token === TOKEN ? 'the project\'s' : token ? 'another' : 'none' });
    if (!process.env.FIGMA_STANDIN_QUIET) console.log(`${new Date().toISOString().slice(11, 19)} ${req.method} ${url.pathname}${url.search}`);
    if (token !== TOKEN) return send(403, { status: 403, err: 'Invalid token' });
    if (url.pathname === '/v1/me') return send(200, { id: '1', handle: 'Practice designer', email: 'designer@example.test' });
    const m = url.pathname.match(/^\/v1\/files\/([A-Za-z0-9]+)(\/nodes)?$/);
    const file = m ? fileOf(m[1]) : null;
    if (!file) return send(404, { status: 404, err: 'Not found' });
    const depth = url.searchParams.has('depth') ? Number(url.searchParams.get('depth')) : Infinity;
    if (!m[2]) return send(200, { name: file.name, lastModified: '2026-12-21T00:00:00Z', version: '1', document: cut(file.document, depth), components: {}, styles: {} });
    const ids = String(url.searchParams.get('ids') || '').split(',').filter(Boolean);
    if (!ids.length) return send(400, { status: 400, err: 'ids is required' });
    return send(200, { name: file.name, lastModified: '2026-12-21T00:00:00Z', version: '1', nodes: Object.fromEntries(ids.map(id => [id, file.byId.has(id) ? { document: cut(file.byId.get(id), depth), components: {}, styles: {} } : null])) });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createStandin().listen(PORT, '127.0.0.1', () => console.log(`Figma stand-in on http://127.0.0.1:${PORT}\n  token ${TOKEN}\n  https://www.figma.com/design/${SHOP_FILE}/Practice-shop      the design as it is\n  https://www.figma.com/design/${DRIFT_FILE}/Practice-shop     three values changed`));
}
