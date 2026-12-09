// The live view of the agent's browser: a stream of pictures shown in an <img>
// (multipart/x-mixed-replace). Where it comes from differs (the platform's relay for a run
// in the cloud, the agent itself on this computer in the desktop app); how the page treats
// it is the same and lives here:
//
//   - The still pictures stay the base of the panel. The stream is laid over them once it
//     has shown a picture, and taken away again when it stops; the person is never told
//     about either, they simply see the stills again.
//   - An <img> cannot say whether its stream is alive (a still page and a dead connection
//     look the same), so the source is asked (`status`): `on` = pictures are being made,
//     `connected` = this page's connection to them is open.
//   - It tries again a few times with growing pauses, then leaves the stills for the rest
//     of the run (an older runner or desktop app, a browser that cannot show the stream).
import { useEffect, useRef, useState } from 'react';

export interface LiveStatus { on: boolean; connected: boolean | null }
export interface LiveSource {
  /** Changes when the stream is another one (another run). */
  key: string;
  /** The address for the <img>, or null when there is none to be had now. */
  open: () => Promise<string | null>;
  status: () => Promise<LiveStatus> | LiveStatus;
}

// The desktop app: the agent serves its own pictures on this computer (cli/src/liveServer.js).
export function loopbackSource(url: string): LiveSource {
  return {
    key: url,
    open: async () => url,
    status: async () => {
      try {
        const r = await fetch(`${url}/state`, { cache: 'no-store' });
        if (!r.ok) return { on: false, connected: false };
        const s = await r.json();
        return { on: s.on === true, connected: typeof s.connected === 'boolean' ? s.connected : null };
      } catch { return { on: false, connected: false }; }
    },
  };
}

const RETRY_MS = [0, 2000, 5000, 10000, 20000];      // then the stills, for the rest of the run
const FIRST_PICTURE_MS = 8000;
const SETTLE_MS = 3000;

export interface LiveStream {
  /** For the <img>; null while there is no stream to show. */
  src: string | null;
  /** The stream has shown a picture and is alive: lay it over the still. */
  playing: boolean;
  onLoad: () => void;
  onError: () => void;
}

export function useLiveStream(source: LiveSource | null, enabled: boolean): LiveStream {
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const live = useRef({ mounted: false, loaded: false, openedAt: 0, attempts: 0, lastTry: 0, opening: false, on: false });
  const key = source?.key || null;
  const sourceRef = useRef(source); sourceRef.current = source;

  useEffect(() => {
    const s = live.current;
    Object.assign(s, { mounted: false, loaded: false, openedAt: 0, attempts: 0, lastTry: 0, opening: false, on: false });
    setSrc(null); setPlaying(false);
    if (!key || !enabled) return;
    let stopped = false;
    const drop = (failed: boolean) => { s.mounted = false; s.loaded = false; if (failed) s.attempts += 1; setSrc(null); setPlaying(false); };
    const tick = async () => {
      const from = sourceRef.current;
      if (!from || stopped) return;
      let st: LiveStatus;
      try { st = await from.status(); } catch { st = { on: false, connected: false }; }
      if (stopped) return;
      s.on = st.on;
      const now = Date.now();
      if (!st.on) { if (s.mounted) drop(false); return; }      // nothing is being shown: the stills are
      if (!s.mounted) {
        if (s.opening || s.attempts >= RETRY_MS.length || now - s.lastTry < RETRY_MS[s.attempts]) return;
        s.opening = true; s.lastTry = now;
        let address: string | null = null;
        try { address = await from.open(); } catch { address = null; }
        s.opening = false;
        if (stopped) return;
        if (!address) { s.attempts += 1; return; }
        s.mounted = true; s.loaded = false; s.openedAt = Date.now();
        setSrc(address);
        return;
      }
      if (s.loaded) {
        if (st.connected === false && now - s.openedAt > SETTLE_MS) drop(true);      // this page's connection went away
        else setPlaying(true);
      } else if (now - s.openedAt > FIRST_PICTURE_MS) drop(true);                    // this browser never showed a picture
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [key, enabled]);

  return {
    src, playing,
    onLoad: () => { const s = live.current; if (!s.mounted) return; s.loaded = true; s.attempts = 0; if (s.on) setPlaying(true); },
    onError: () => { const s = live.current; if (!s.mounted) return; s.mounted = false; s.loaded = false; s.attempts += 1; setSrc(null); setPlaying(false); },
  };
}
