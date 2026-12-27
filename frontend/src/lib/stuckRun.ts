// Before a test is started from a list: can anything take it? Asked of the same route and said in the
// same words as on the test's own page (runRoute.ts), where the run window also offers the ways out.
import { describeRoute, type RouteContext, type RouteSaying } from './runRoute';
import { fetchRunRoute } from './useRunRoute';
import { detectExtension } from './extensionBridge';

/** What to say when nothing of the workspace can take this test now, else null. An answer that cannot
 *  be read holds nothing back: the server decides when the run starts. `several`: more than one is
 *  started, which one browser window cannot do. */
export async function stuckSaying(sessionId: string, desktopWorker: RouteContext['desktopWorker'], several = false): Promise<RouteSaying | null> {
  try {
    const route = await fetchRunRoute({ sessionId });
    const extension = !several && !desktopWorker && !!(await detectExtension().catch(() => null));
    const saying = describeRoute(route, { extension, desktopWorker, browserPossible: !several });
    // 'browser': nothing but this browser can, and a click on a list does not start that.
    return (saying.place === 'none' && saying.tone === 'stop') || saying.place === 'browser' ? saying : null;
  } catch { return null; }
}

/** The first of these tests that nothing can take now. Asked for at most 20 of them. */
export async function firstStuck<T extends { id: string }>(tests: T[], desktopWorker: RouteContext['desktopWorker']): Promise<{ test: T; saying: RouteSaying } | null> {
  const found = await Promise.all(tests.slice(0, 20).map(async test => ({ test, saying: await stuckSaying(test.id, desktopWorker, true) })));
  return (found.find(f => f.saying) as { test: T; saying: RouteSaying } | undefined) ?? null;
}
