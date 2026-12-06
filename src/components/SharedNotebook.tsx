'use client';

import { useEffect, useRef, useState } from 'react';
import type { Item, Page, Stroke } from '@/lib/db';
import { paintPage } from '@/lib/files';
import { pageH, pageW } from '@/lib/ink';

interface Shared {
  notebook: { title: string; color: string };
  pages: Page[];
  strokes: Stroke[];
  items: Item[];
}

function SharedPage({ token, page, strokes, items }: { token: string; page: Page; strokes: Stroke[]; items: Item[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const scale = Math.min(2, window.devicePixelRatio || 1) * Math.min(1, c.clientWidth / pageW(page));
    c.width = Math.round(pageW(page) * scale);
    c.height = Math.round(pageH(page) * scale);
    const ctx = c.getContext('2d')!;
    ctx.scale(scale, scale);
    const opened: ImageBitmap[] = [];
    paintPage(ctx, page, strokes, items, async (id) => {
      const r = await fetch(`/api/share/${token}/assets/${encodeURIComponent(id)}`);
      if (!r.ok) return null;
      const b = await createImageBitmap(await r.blob());
      opened.push(b);
      return b;
    }).finally(() => opened.forEach((b) => b.close()));
  }, [token, page, strokes, items]);
  return <canvas ref={ref} className="w-full bg-white rounded-md shadow-lg" style={{ aspectRatio: `${pageW(page)} / ${pageH(page)}` }} />;
}

export default function SharedNotebook({ token }: { token: string }) {
  const [data, setData] = useState<Shared | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`/api/share/${token}`)
      .then(async (r) => {
        const b = await r.json();
        if (!r.ok) throw new Error(b.error ?? 'Not found');
        setData(b);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Could not load'));
  }, [token]);

  if (err) return <main className="p-10 text-center text-slate-500">{err}</main>;
  if (!data) return <main className="p-10 text-center text-slate-500">Loading…</main>;
  return (
    <main className="max-w-4xl mx-auto px-4 py-8">
      <header className="flex items-center gap-3 mb-6">
        <span className="h-8 w-2 rounded" style={{ background: data.notebook.color }} />
        <div>
          <h1 className="text-2xl font-bold">{data.notebook.title}</h1>
          <p className="text-sm text-slate-500">
            {data.pages.length} page{data.pages.length === 1 ? '' : 's'} · shared read-only from iNotes
          </p>
        </div>
      </header>
      <div className="space-y-8">
        {data.pages.map((p, i) => (
          <section key={p.id}>
            {p.section && (
              <h2 className="flex items-center gap-2 mb-3 pb-1 text-lg font-semibold border-b-2" style={{ borderColor: p.section.color }}>
                <span className="h-3 w-3 rounded" style={{ background: p.section.color }} />
                {p.section.name}
              </h2>
            )}
            <SharedPage token={token} page={p} strokes={data.strokes.filter((s) => s.pageId === p.id)} items={data.items.filter((it) => it.pageId === p.id)} />
            <div className="text-center text-xs text-slate-500 mt-2">{i + 1}</div>
          </section>
        ))}
      </div>
    </main>
  );
}
