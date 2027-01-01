// The command-line runner as the pages show it. It is not on npm: it is built once from this
// repository (`npm run build:runner`) into one file, and installed from that file. So no page
// shows `npx <name>`, which would fetch whatever somebody else publishes under that name.
export const CLI_COMMAND = 'replayable-runner';
export const CLI_FILE = 'replayable-runner-1.0.0.tgz';
/** On the computer or the build machine that runs the tests, with the file beside it. */
export const CLI_INSTALL = `npm install -g ./${CLI_FILE}`;
export const CLI_BROWSER = 'npx playwright@1.62.1 install --with-deps chromium';

/** The server a command talks to: this dashboard's own address, which passes /api on. Always said,
 *  because a build machine's own "localhost" is not this server. */
export const serverOption = (origin: string) => `--api-url ${origin.replace(/\/+$/, '')}`;
/** An address only the server's own computer can open: a build machine elsewhere needs another one. */
export const onlyOnServer = (origin: string) => { try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname); } catch { return false; } };
