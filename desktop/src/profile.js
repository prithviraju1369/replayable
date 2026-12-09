// Which folder holds this run's settings, sign-in and downloaded browsers.
//
// An installed app and a development run (`npm start`) never share one: the installed app
// talks to the production service and a development run to a local backend, and a shared
// settings.json carries the server address and the session from one into the other.
import path from 'path';

// `installedDir` is Electron's default userData for the product name (…/Replayable).
// `exists` is fs.existsSync, passed in so the choice can be tested without a file system.
export function chooseUserData({ isPackaged, installedDir, appData, override, exists }) {
  // A separate profile for automated checks or a second account.
  if (override) return override;
  if (isPackaged) return installedDir;
  // Development profiles created before the rename sit under the package name; keep using
  // one that exists so the sign-in, worker keys and downloaded browsers carry over.
  const legacy = path.join(appData, '@replayable', 'desktop');
  if (exists(path.join(legacy, 'settings.json'))) return legacy;
  return path.join(appData, 'Replayable Dev');
}
