// Turns the device profile carried in a job into Playwright context options.
// Playwright's descriptors bring viewport, user agent, device scale factor, isMobile and
// hasTouch; a profile without a Playwright name (plain desktop sizes) only sets the viewport.
import { devices } from 'playwright';

// Phone and tablet descriptors emulate a mobile browser (`isMobile`), which Playwright
// only does in Chromium. The backend refuses the combination before a run is created
// (lib/devices.js deviceEngineRefusal); this is the same rule for a job that got here anyway.
export const MOBILE_EMULATION_ENGINES = new Set(['chromium']);
export function mobileEmulationError(profile, engine) {
  if (!engine || MOBILE_EMULATION_ENGINES.has(engine)) return null;
  const descriptor = profile?.playwright ? devices[profile.playwright] : null;
  if (!descriptor?.isMobile) return null;
  return `${profile.label || profile.playwright} cannot be emulated in ${engine === 'firefox' ? 'Firefox' : engine === 'webkit' ? 'WebKit' : engine}: phone and tablet emulation needs Chromium. Pick a desktop screen size for this browser.`;
}

export function contextOptionsForDevice(profile, { defaultViewport = { width: 1920, height: 1080 }, defaultUserAgent, engine = 'chromium' } = {}) {
  const refusal = mobileEmulationError(profile, engine);
  if (refusal) throw Object.assign(new Error(refusal), { code: 'DEVICE_ENGINE' });
  // No default user agent (a remote grid browser) leaves the browser's own in place.
  const ua = defaultUserAgent ? { userAgent: defaultUserAgent } : {};
  if (!profile) return { viewport: defaultViewport, ...ua };
  const descriptor = profile.playwright ? devices[profile.playwright] : null;
  if (descriptor) {
    // `defaultBrowserType` is a hint for Playwright Test, not a context option.
    const { defaultBrowserType: _ignored, ...opts } = descriptor;
    return opts;
  }
  return { viewport: profile.viewport || defaultViewport, ...ua };
}
