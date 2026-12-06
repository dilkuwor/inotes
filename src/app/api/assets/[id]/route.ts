import type { NextRequest } from 'next/server';
import { currentUser, unauthorized } from '@/server/auth';
import { getObject, putObject } from '@/server/storage';

const MAX_BYTES = 25 * 1024 * 1024;
const key = (userId: string, id: string) => `${userId}/${id}`;
const validId = (id: string) => /^[\w-]{1,80}$/.test(id);

/** Upload an image / PDF page. Assets never change once written. */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  if (!validId(id)) return Response.json({ error: 'Bad id' }, { status: 400 });
  const body = await req.arrayBuffer();
  if (!body.byteLength || body.byteLength > MAX_BYTES) return Response.json({ error: 'Bad size' }, { status: 413 });
  await putObject(key(user.id, id), body, req.headers.get('content-type') || 'application/octet-stream');
  return Response.json({ ok: true });
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  if (!validId(id)) return Response.json({ error: 'Bad id' }, { status: 400 });
  const obj = await getObject(key(user.id, id));
  if (!obj) return Response.json({ error: 'Not found' }, { status: 404 });
  return new Response(obj.body, {
    headers: { 'Content-Type': obj.headers.get('content-type') ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' },
  });
}
