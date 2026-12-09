// Screenshot storage for cloud evidence. Local disk under SCREENSHOTS_DIR by default
// (served by /api/screenshots); S3 when S3_BUCKET is set (served through signed URLs).
// Device evidence never passes through here — the local worker keeps and serves it.
import fs from 'fs';
import path from 'path';

const SCREENSHOTS_DIR = process.env.SCREENSHOTS_DIR || '/tmp/qa-screenshots';
const SIGNED_URL_TTL = 3600;

export function isS3Configured() {
  return !!process.env.S3_BUCKET;
}

let s3Client = null;
async function s3() {
  if (s3Client) return s3Client;
  const { S3Client } = await import('@aws-sdk/client-s3');
  s3Client = new S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {}),
  });
  return s3Client;
}

export function safeKey(runId, filename) {
  if (!/^[0-9a-f-]{36}$/i.test(runId)) throw new Error('bad run id');
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(filename)) throw new Error('bad filename');
  return `${runId}/${filename}`;
}

export async function putScreenshot(runId, filename, buffer, contentType = 'image/png') {
  const key = safeKey(runId, filename);
  if (isS3Configured()) {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    await (await s3()).send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: buffer, ContentType: contentType }));
  } else {
    const dir = path.join(SCREENSHOTS_DIR, runId);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, filename), buffer);
  }
  return { key, url: `/api/screenshots/${key}` };
}

// The bytes of one picture of one run, from the disk or from object storage; null when it is in
// neither (kept on the computer that ran it, or no longer kept). `filename` is a plain image name.
export async function readScreenshot(runId, filename, { most = 10 * 1024 * 1024 } = {}) {
  const run = String(runId || ''), name = String(filename || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(run)) return null;
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,115}\.(png|jpe?g)$/i.test(name) || name.includes('..')) return null;
  const file = path.join(SCREENSHOTS_DIR, run, name);
  try { const st = fs.statSync(file); if (st.isFile() && st.size <= most) return fs.readFileSync(file); if (st.isFile()) return null; } catch { /* not on the disk */ }
  if (!isS3Configured()) return null;
  try {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    const r = await (await s3()).send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: `${run}/${name}` }));
    if (Number(r.ContentLength) > most) return null;
    return Buffer.from(await r.Body.transformToByteArray());
  } catch { return null; }
}

// Where a cloud screenshot can be fetched from right now (signed for S3).
export async function resolveUrl(key) {
  if (!isS3Configured()) return null; // static middleware serves the disk copy
  const { GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  return getSignedUrl(await s3(), new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }), { expiresIn: SIGNED_URL_TTL });
}

// Removes one picture of one run, on the disk and in object storage. `runId` is the run the
// caller is acting on (never taken from a path somebody reported) and `filename` a plain
// image file name: no folders, no dot names. Anything else removes nothing.
export async function removeScreenshot(runId, filename) {
  const run = String(runId || ''), name = String(filename || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(run)) return false;
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,115}\.(png|jpe?g)$/i.test(name) || name.includes('..')) return false;
  fs.rmSync(path.join(SCREENSHOTS_DIR, run, name), { force: true });
  if (isS3Configured()) await deleteObjects([`${run}/${name}`]).catch(() => {});
  return true;
}

// Removes a run's pictures wherever they are: object storage and the shared disk (a
// cloud run's pictures are on the disk until the run ends, see offloadRunScreenshots).
export async function deleteRunScreenshots(runId) {
  let n = 0;
  if (isS3Configured()) {
    const { ListObjectsV2Command, DeleteObjectsCommand } = await import('@aws-sdk/client-s3');
    const client = await s3();
    const listed = await client.send(new ListObjectsV2Command({ Bucket: process.env.S3_BUCKET, Prefix: `${runId}/` }));
    const objects = (listed.Contents || []).map(o => ({ Key: o.Key }));
    if (objects.length) await client.send(new DeleteObjectsCommand({ Bucket: process.env.S3_BUCKET, Delete: { Objects: objects } }));
    n += objects.length;
  }
  const dir = path.join(SCREENSHOTS_DIR, runId);
  if (fs.existsSync(dir)) {
    n += fs.readdirSync(dir).length;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return n;
}

// The size of a run's pictures on the shared disk (a cloud run writes them there without
// an upload). One directory read, at the end of a run; 0 when there is none.
export function runScreenshotBytesOnDisk(runId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(runId))) return 0;
  const dir = path.join(SCREENSHOTS_DIR, runId);
  try { return fs.readdirSync(dir).reduce((sum, f) => { try { const st = fs.statSync(path.join(dir, f)); return sum + (st.isFile() ? st.size : 0); } catch { return sum; } }, 0); }
  catch { return 0; }
}

// A cloud run's pictures are written to the disk the runner shares with the backend. When
// the run has ended they are moved to object storage (where it is configured) and the
// disk copy is removed: a 10-step run is about 5 MB and the disk is the server's own.
// The screenshot route looks on the disk first and in object storage second, so a picture
// is always found, before and after the move.
export async function offloadRunScreenshots(runId) {
  if (!isS3Configured() || !/^[0-9a-f-]{36}$/i.test(String(runId))) return 0;
  const dir = path.join(SCREENSHOTS_DIR, runId);
  if (!fs.existsSync(dir)) return 0;
  const { PutObjectCommand } = await import('@aws-sdk/client-s3');
  const client = await s3();
  const files = fs.readdirSync(dir).filter(f => /^[A-Za-z0-9._-]{1,120}\.(png|jpe?g)$/i.test(f));
  for (const f of files) {
    await client.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: `${runId}/${f}`, Body: fs.readFileSync(path.join(dir, f)), ContentType: /\.png$/i.test(f) ? 'image/png' : 'image/jpeg' }));
  }
  // Only after every file is stored.
  fs.rmSync(dir, { recursive: true, force: true });
  return files.length;
}

// A picture sent inline with a step result (a run in the person's own browser sends JPEG
// data URLs): stored as a file like any other picture instead of inside the database row.
// Returns the path to keep on the result, or null when the value is not such a picture.
const INLINE_PICTURE = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/;
export async function storeInlineScreenshot(runId, sequence, dataUrl) {
  const m = INLINE_PICTURE.exec(String(dataUrl || ''));
  if (!m || !/^[0-9a-f-]{36}$/i.test(String(runId)) || !Number.isInteger(Number(sequence))) return null;
  const buffer = Buffer.from(m[2], 'base64');
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) return null;
  const filename = `step-${Number(sequence)}.${m[1] === 'png' ? 'png' : 'jpg'}`;
  const { key } = await putScreenshot(runId, filename, buffer, `image/${m[1]}`);
  return { path: key, bytes: buffer.length };
}

// ---- other run data kept as objects (network logs) ----
export async function putObject(key, buffer, contentType = 'application/octet-stream') {
  const { PutObjectCommand } = await import('@aws-sdk/client-s3');
  await (await s3()).send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: buffer, ContentType: contentType }));
}
export async function getObject(key) {
  const { GetObjectCommand } = await import('@aws-sdk/client-s3');
  const out = await (await s3()).send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
  return Buffer.from(await out.Body.transformToByteArray());
}
export async function deleteObjects(keys) {
  const list = (keys || []).filter(Boolean);
  if (!list.length || !isS3Configured()) return 0;
  const { DeleteObjectsCommand } = await import('@aws-sdk/client-s3');
  for (let i = 0; i < list.length; i += 500) await (await s3()).send(new DeleteObjectsCommand({ Bucket: process.env.S3_BUCKET, Delete: { Objects: list.slice(i, i + 500).map(Key => ({ Key })) } }));
  return list.length;
}
