import type { NextRequest } from 'next/server';
import { loadShared } from '@/server/share';

export async function GET(_req: NextRequest, ctx: RouteContext<'/api/share/[token]'>) {
  const { token } = await ctx.params;
  const data = await loadShared(token);
  if (!data) return Response.json({ error: 'This link is not valid any more.' }, { status: 404 });
  const { notebook, pages, strokes, items } = data;
  return Response.json(
    { notebook: { title: notebook.title, color: notebook.color }, pages, strokes, items },
    { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } },
  );
}
