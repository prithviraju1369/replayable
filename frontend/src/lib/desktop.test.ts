import test from 'node:test';
import assert from 'node:assert/strict';

// desktop.ts reads the app's bridge when it is loaded, so the bridge is put in place first.
let tell: (s: any) => void = () => {};
const status = (state: string, error: string | null = null) => ({ hostname: 'CPC-PC', worker: { state, error, keyError: null } });
(globalThis as any).window = { qaDesktop: { status: async () => status('starting'), onStatus: (cb: (s: any) => void) => { tell = cb; return () => {}; } } };
const { startedHere, thisComputer, thisComputerGettingReady } = await import('./desktop.ts');
await new Promise(r => setTimeout(r, 0));

test('inside the desktop app a request that starts runs says which computer it is, and that it is getting ready while it is', () => {
  // The first start: the app is downloading the test browser.
  assert.equal(thisComputer(), 'CPC-PC');
  assert.equal(thisComputerGettingReady(), true);
  assert.deepEqual(startedHere({ execution: 'auto' }), { execution: 'auto', fromComputer: 'CPC-PC', fromComputerState: 'starting' });
  // Its engine runs: only the name.
  tell(status('running'));
  assert.equal(thisComputerGettingReady(), false);
  assert.deepEqual(startedHere({ execution: 'auto' }), { execution: 'auto', fromComputer: 'CPC-PC' });
  // The download failed: nothing is on its way, so nothing is to be waited for.
  tell(status('starting', 'Could not prepare the browser (code 1)'));
  assert.deepEqual(startedHere({}), { fromComputer: 'CPC-PC' });
  // Paused.
  tell(status('stopped'));
  assert.deepEqual(startedHere({}), { fromComputer: 'CPC-PC' });
  tell(status('starting'));
  assert.deepEqual(startedHere({}), { fromComputer: 'CPC-PC', fromComputerState: 'starting' });
});
