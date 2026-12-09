// Addresses outside the dashboard, each in one place.

// Where a person gets the Chrome recorder and the desktop app. Neither is in a store: both are
// built from their source (the docs page says how). A server that offers its own builds sets
// VITE_RECORDER_INSTALL_URL / VITE_DESKTOP_DOWNLOAD_URL to where they are.
export const EXTENSION_INSTALL_URL = (import.meta.env.VITE_RECORDER_INSTALL_URL as string | undefined) || '/docs#install-recorder';
export const DESKTOP_DOWNLOAD_URL = (import.meta.env.VITE_DESKTOP_DOWNLOAD_URL as string | undefined) || '/docs#install-desktop';

// Schedules are kept by the desktop app on the computer that runs them: the web app has no
// schedules page, so every place that mentions them says where they are set (one wording).
export const SCHEDULES_WHERE = 'Schedules are set in the desktop app, on the computer that runs them: open the app → Where tests run → Scheduled runs on this computer.';
