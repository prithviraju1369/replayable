// Downloads at replay. Every file any page of the run starts to download is noted in the
// order it started; a `download` step (downloadCheck.js) takes the next one nobody has
// taken, waiting for it up to the step's time. Nothing has to be armed before the click
// that downloads: the browser tells of a download whenever it starts.
//
// The file is read from the browser's own stream (which also works for a browser on
// BrowserStack, where there is no local path), counted in full for its size and kept up
// to DOWNLOAD_MAX_BYTES for its text. Nothing of it is stored with the run.
import { DOWNLOAD_MAX_BYTES, textOfBytes } from './downloadCheck.js';

export function createDownloadLog() {
  const seen = [];
  let taken = 0;
  let wake = [];
  const note = (download) => { seen.push(download); const w = wake; wake = []; w.forEach(fn => fn()); };
  const attach = (page) => { try { page.on('download', note); } catch { /* a page that is going away */ } };
  return {
    attach,
    attachContext(context) { for (const p of context.pages()) attach(p); context.on?.('page', attach); },
    // The next download not yet taken by a step, or null when none starts in time.
    async next(timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      while (seen.length <= taken) {
        const left = deadline - Date.now();
        if (left <= 0) return null;
        await new Promise((resolve) => { const t = setTimeout(resolve, Math.min(left, 500)); wake.push(() => { clearTimeout(t); resolve(); }); });
      }
      return seen[taken++];
    },
    count: () => seen.length,
  };
}

// → { fileName, size, text, tooLarge?, failure? }: `text` null for what is not text.
export async function readDownload(download, { maxBytes = DOWNLOAD_MAX_BYTES, timeoutMs = 60000 } = {}) {
  const fileName = String(download.suggestedFilename() || '');
  const work = (async () => {
    const failure = await download.failure();
    if (failure) return { fileName, failure: String(failure) };
    const stream = await download.createReadStream();
    if (!stream) return { fileName, failure: 'the browser did not hand over the file' };
    const chunks = [];
    let size = 0, kept = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      if (kept < maxBytes) { const part = chunk.length > maxBytes - kept ? chunk.subarray(0, maxBytes - kept) : chunk; chunks.push(part); kept += part.length; }
    }
    const tooLarge = size > maxBytes;
    return { fileName, size, text: tooLarge ? null : textOfBytes(Buffer.concat(chunks), fileName), ...(tooLarge ? { tooLarge: true } : {}) };
  })();
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve({ fileName, failure: `it was still downloading after ${Math.round(timeoutMs / 1000)} s` }), timeoutMs); });
  try { return await Promise.race([work, late]); }
  finally { clearTimeout(timer); download.delete?.().catch(() => {}); }
}
