import 'server-only';
import { AwsClient } from 'aws4fetch';

const BUCKET = process.env.S3_BUCKET ?? 'inotes-assets';
let client: AwsClient | null = null;
let bucketReady: Promise<void> | null = null;

export const hasStorage = () => !!process.env.S3_ENDPOINT;

function s3() {
  if (!client) {
    client = new AwsClient({
      accessKeyId: process.env.S3_ACCESS_KEY!,
      secretAccessKey: process.env.S3_SECRET_KEY!,
      region: process.env.S3_REGION || 'us-east-1',
      service: 's3',
    });
  }
  return client;
}

/** Path-style URL (MinIO). */
const url = (key = '') => `${process.env.S3_ENDPOINT!.replace(/\/$/, '')}/${BUCKET}${key ? `/${key.split('/').map(encodeURIComponent).join('/')}` : ''}`;

async function ensureBucket() {
  if (!bucketReady) {
    bucketReady = (async () => {
      const head = await s3().fetch(url(), { method: 'HEAD' });
      if (head.ok) return;
      const res = await s3().fetch(url(), { method: 'PUT' });
      if (!res.ok && res.status !== 409) throw new Error(`Could not create bucket: ${res.status} ${await res.text()}`);
    })().catch((err) => {
      bucketReady = null;
      throw err;
    });
  }
  return bucketReady;
}

export async function putObject(key: string, body: ArrayBuffer, type: string) {
  await ensureBucket();
  // Sign, then send the bytes ourselves. Passing the signed Request to fetch inside Next.js streams the
  // body chunked with no Content-Length, which MinIO/S3 reject (411 MissingContentLength).
  const signed = await s3().sign(url(key), { method: 'PUT', body, headers: { 'Content-Type': type } });
  const res = await fetch(signed.url, { method: 'PUT', headers: signed.headers, body, cache: 'no-store' });
  if (!res.ok) throw new Error(`Upload failed: ${res.status} ${await res.text()}`);
}

export async function getObject(key: string) {
  await ensureBucket();
  const res = await s3().fetch(url(key));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  return res;
}

export async function deleteObject(key: string) {
  await ensureBucket();
  await s3().fetch(url(key), { method: 'DELETE' });
}
