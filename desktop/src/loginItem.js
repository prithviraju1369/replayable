// "Start Replayable when I sign in to this computer": schedules only run while the app is
// open, so the app can ask the system to start it at sign-in. Only an installed app may
// (a development run would register the bare Electron program), and only where Electron
// supports it (macOS and Windows).
export const AT_LOGIN_ARG = '--at-login';

export function loginItemSupported({ platform, isPackaged }) {
  return !!isPackaged && (platform === 'darwin' || platform === 'win32');
}

// What to hand app.setLoginItemSettings. Windows starts the app with a marker argument, so
// a start at sign-in can stay in the tray instead of opening a window over the desktop.
export function loginItemSettings(platform, enabled) {
  return platform === 'win32' ? { openAtLogin: !!enabled, args: [AT_LOGIN_ARG] } : { openAtLogin: !!enabled };
}

// What to hand app.getLoginItemSettings: Windows only finds the entry when asked with the
// same arguments it was saved with.
export function loginItemQuery(platform) {
  return platform === 'win32' ? { args: [AT_LOGIN_ARG] } : {};
}

// Whether this start is the system's own, at sign-in (then no window is opened).
export function startedAtLogin({ platform, argv = [], info = null }) {
  if (platform === 'win32') return Array.isArray(argv) && argv.includes(AT_LOGIN_ARG);
  return !!info?.wasOpenedAtLogin;
}
