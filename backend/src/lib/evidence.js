// Where the screenshots of a run on one of the organization's computers go.
//
// Until 2026-11-23 they stayed on the computer unless the person had switched uploading on
// in the desktop app, or was not at that computer (a teammate's run, a run started on
// another computer). So a workspace WITH online screenshots still got pictures
// that only that computer could show, and a browser that asked to "allow apps on device".
//
// The rule, decided when a run is handed to a computer (routes/workers.js lease):
//   - screenshots are not kept online: the computer keeps them (null = as it is set);
//   - the computer is set to keep its screenshots to itself (workers.keep_screenshots_local):
//     'device', whoever asked. Nothing leaves it;
//   - the run is for somebody who is not at this computer: 'cloud', as before (a picture
//     on that computer would be out of their reach; when storage is used up the step says
//     so in the picture's place);
//   - otherwise 'cloud' while the organization can keep another picture (the server keeps
//     it: usageService.storageFull), and the computer
//     keeps them when it cannot, so that they are at least there.
// A computer that uploads everything by its own setting (`--evidence cloud`) is not told
// anything unless it is to keep them ('device').
//
// Pure: the caller reads the settings, the computer and the storage.
// → 'cloud' | 'device' | null (null: say nothing, the computer does as it is set to)
export function screenshotsFor({ cloudEvidence = false, keepLocal = false, askerElsewhere = false, storageFull = false } = {}) {
  if (!cloudEvidence) return null;
  if (keepLocal) return 'device';
  if (askerElsewhere) return 'cloud';
  return storageFull ? null : 'cloud';
}

// May this computer's screenshots reach somebody who is not at it? What a teammate's run
// needs (lib/runRoute.js mayTake `uploadsPictures`, jobService mayTakeSql): it uploads them
// (by its own setting, or for a job that says so: desktop app 1.1.21 and later), and it is
// not set to keep them to itself.
export function uploadsScreenshots({ capabilities = {}, keepLocal = false } = {}) {
  if (keepLocal) return false;
  return capabilities?.evidence === 'cloud' || capabilities?.jobEvidence === true;
}
