import type { NextRequest } from 'next/server';
import { loadShared } from '@/server/share';
import { getObject } from '@/server/storage';

/** Images of a shared notebook (only those the notebook actually uses). */
export async function GET(_req: NextRequest, ctx: RouteContext<'/api/share/[token]/assets/[id]'>) {
  const { token, id } = await ctx.params;
  const data = await loadShared(token);
  if (!data || !data.assetIds.has(id)) return new Response('Not found', { status: 404 });
  const obj = await getObject(`${data.userId}/${id}`);
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, {
    headers: { 'Content-Type': obj.headers.get('content-type') ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=3600', 'X-Robots-Tag': 'noindex' },
  });
}
