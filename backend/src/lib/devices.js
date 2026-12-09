// Device emulation profiles a run can use. The backend owns the catalogue (ids are
// stored on runs and validated here); the runner receives the whole profile in the job
// payload and turns `playwright` into Playwright's device descriptor (viewport, user
// agent, scale factor, touch) or falls back to the plain viewport.
export const DEVICE_PROFILES = [
  { id: 'desktop', label: 'Desktop', kind: 'desktop', viewport: { width: 1920, height: 1080 }, playwright: null },
  { id: 'laptop', label: 'Laptop', kind: 'desktop', viewport: { width: 1366, height: 768 }, playwright: null },
  { id: 'iphone-15', label: 'iPhone 15', kind: 'phone', viewport: { width: 393, height: 659 }, playwright: 'iPhone 15' },
  { id: 'iphone-15-landscape', label: 'iPhone 15 landscape', kind: 'phone', viewport: { width: 734, height: 343 }, playwright: 'iPhone 15 landscape' },
  { id: 'iphone-se', label: 'iPhone SE', kind: 'phone', viewport: { width: 320, height: 568 }, playwright: 'iPhone SE' },
  { id: 'pixel-7', label: 'Pixel 7', kind: 'phone', viewport: { width: 412, height: 839 }, playwright: 'Pixel 7' },
  { id: 'galaxy-s9', label: 'Galaxy S9+', kind: 'phone', viewport: { width: 320, height: 658 }, playwright: 'Galaxy S9+' },
  { id: 'ipad', label: 'iPad', kind: 'tablet', viewport: { width: 810, height: 1080 }, playwright: 'iPad (gen 7)' },
  { id: 'ipad-pro-11', label: 'iPad Pro 11', kind: 'tablet', viewport: { width: 834, height: 1194 }, playwright: 'iPad Pro 11' },
  { id: 'ipad-pro-11-landscape', label: 'iPad Pro 11 landscape', kind: 'tablet', viewport: { width: 1194, height: 834 }, playwright: 'iPad Pro 11 landscape' },
];

export const DEFAULT_DEVICE = 'desktop';

export function getDeviceProfile(id) {
  return DEVICE_PROFILES.find(d => d.id === (id || DEFAULT_DEVICE)) || null;
}

// Throws a 400-style error for unknown ids so routes can reject bad input uniformly.
export function requireDeviceProfile(id) {
  const profile = getDeviceProfile(id);
  if (!profile) throw Object.assign(new Error(`Unknown device profile "${id}". Known: ${DEVICE_PROFILES.map(d => d.id).join(', ')}`), { status: 400 });
  return profile;
}

// Phone and tablet profiles are Playwright device descriptors, and every one of them sets
// `isMobile`, which Playwright emulates in Chromium only (Firefox rejects the option
// outright). A run on any other engine, built-in or on BrowserStack, is refused before it
// is created instead of failing when the browser opens.
export const MOBILE_EMULATION_ENGINES = ['chromium'];

export function emulatesMobile(profile) {
  return !!profile?.playwright;
}

// null when the profile can run on the engine, else the sentence for a 400.
export function deviceEngineRefusal(profile, engine, engineLabel = null) {
  if (!engine || MOBILE_EMULATION_ENGINES.includes(engine) || !emulatesMobile(profile)) return null;
  return `${profile.label} cannot be emulated in ${engineLabel || engine}: phone and tablet emulation needs Chromium. Pick a desktop screen size, or run this device in Chromium.`;
}

export function requireDeviceForEngines(profile, engines = []) {
  for (const e of engines) {
    const refusal = deviceEngineRefusal(profile, e.engine || e.id, e.label);
    if (refusal) throw Object.assign(new Error(refusal), { status: 400, code: 'DEVICE_ENGINE' });
  }
}
