'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Notebook } from '@/lib/db';
import { createNotebook } from '@/lib/repo';
import { exportBackup, importBackup } from '@/lib/files';
import { setSettings, useSettings } from '@/lib/settings';

function NotebookCard({ nb, pageCount }: { nb: Notebook; pageCount: number }) {
  return (
    <Link href={`/notebook?id=${nb.id}`} className="group block">
      <div
        className="relative aspect-[3/4] rounded-r-xl rounded-l-sm shadow-md group-active:scale-95 transition-transform p-4 flex flex-col justify-between text-white"
        style={{ background: `linear-gradient(135deg, ${nb.color}, ${nb.color}cc)` }}
      >
        <div className="absolute left-2 top-0 bottom-0 w-1 bg-black/15" />
        <button
          className="self-end text-xl leading-none"
          title={nb.favorite ? 'Unfavorite' : 'Favorite'}
          onClick={(e) => {
            e.preventDefault();
            db.notebooks.update(nb.id, { favorite: !nb.favorite });
          }}
        >
          {nb.favorite ? '★' : '☆'}
        </button>
        <div className="font-semibold text-lg leading-tight break-words">{nb.title}</div>
      </div>
      <div className="mt-2 text-xs opacity-60">
        {pageCount} page{pageCount === 1 ? '' : 's'} · {new Date(nb.updatedAt).toLocaleDateString()}
      </div>
    </Link>
  );
}

export default function Library() {
  const router = useRouter();
  const settings = useSettings();
  const [q, setQ] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [busy, setBusy] = useState('');
  const restoreRef = useRef<HTMLInputElement>(null);

  const notebooks = useLiveQuery(() => db.notebooks.orderBy('updatedAt').reverse().toArray(), []);
  const pageCounts = useLiveQuery(async () => {
    const m = new Map<string, number>();
    await db.pages.each((p) => m.set(p.notebookId, (m.get(p.notebookId) ?? 0) + 1));
    return m;
  }, []);
  const needle = q.trim().toLowerCase();
  const textHits = useLiveQuery(async () => {
    if (!needle) return [];
    const items = await db.items.filter((i) => i.type === 'text' && i.data.toLowerCase().includes(needle)).toArray();
    const hits = [];
    for (const it of items) {
      const page = await db.pages.get(it.pageId);
      const nb = page && (await db.notebooks.get(page.notebookId));
      if (page && nb) hits.push({ id: it.id, pageId: page.id, notebook: nb.title, text: it.data });
    }
    return hits;
  }, [needle]);

  const shown = (notebooks ?? []).filter((n) => !needle || n.title.toLowerCase().includes(needle));
  const favorites = shown.filter((n) => n.favorite);

  const newNotebook = async () => {
    const { pageId } = await createNotebook();
    router.push(`/editor?id=${pageId}`);
  };

  const grid = (list: Notebook[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-6">
      {list.map((nb) => (
        <NotebookCard key={nb.id} nb={nb} pageCount={pageCounts?.get(nb.id) ?? 0} />
      ))}
    </div>
  );

  return (
    <main className="min-h-full max-w-5xl mx-auto px-5 pb-16 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <header className="flex items-center gap-3 mb-6">
        <h1 className="text-3xl font-bold mr-auto">iNotes</h1>
        <button className="h-10 px-3 rounded-lg hover:bg-black/5 dark:hover:bg-white/10" onClick={() => setShowSettings((s) => !s)} title="Settings">
          ⚙️
        </button>
        <button className="h-10 px-4 rounded-lg bg-blue-600 text-white font-medium active:scale-95" onClick={newNotebook}>
          ＋ New notebook
        </button>
      </header>

      {showSettings && (
        <section className="mb-6 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-slate-800 p-4 space-y-3 text-sm">
          <label className="flex items-center justify-between gap-4">
            Theme
            <select
              className="rounded-md border border-black/10 dark:border-white/20 bg-transparent px-2 py-1"
              value={settings.theme}
              onChange={(e) => setSettings({ theme: e.target.value as typeof settings.theme })}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="flex items-center justify-between gap-4">
            Draw with finger (when you have no Apple Pencil)
            <input type="checkbox" checked={settings.fingerDraw} onChange={(e) => setSettings({ fingerDraw: e.target.checked })} />
          </label>
          <div className="flex gap-2 pt-1">
            <button className="rounded-md border border-black/10 dark:border-white/20 px-3 py-1.5" onClick={() => exportBackup()}>
              ⬇️ Back up all notes
            </button>
            <button className="rounded-md border border-black/10 dark:border-white/20 px-3 py-1.5" onClick={() => restoreRef.current?.click()}>
              ⬆️ Restore backup
            </button>
            <span className="self-center opacity-60">{busy}</span>
          </div>
          <p className="opacity-60">Notes are stored only on this device. Back up regularly.</p>
          <input
            ref={restoreRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setBusy('Restoring…');
              try {
                await importBackup(f);
                setBusy('Restored ✓');
              } catch (err) {
                setBusy(err instanceof Error ? err.message : 'Restore failed');
              }
            }}
          />
        </section>
      )}

      <input
        type="search"
        placeholder="Search notebooks and typed text…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="w-full mb-8 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-slate-800 px-4 py-3"
      />

      {notebooks && notebooks.length === 0 && (
        <div className="text-center py-20 opacity-70">
          <div className="text-5xl mb-4">📓</div>
          No notebooks yet. Tap <b>New notebook</b> and start writing with your Apple Pencil.
        </div>
      )}

      {needle && !!textHits?.length && (
        <section className="mb-10">
          <h2 className="text-sm uppercase opacity-60 mb-3">Text matches</h2>
          <ul className="space-y-2">
            {textHits.map((h) => (
              <li key={h.id}>
                <Link href={`/editor?id=${h.pageId}`} className="block rounded-lg bg-white dark:bg-slate-800 px-4 py-2 border border-black/5 dark:border-white/10">
                  <span className="text-xs opacity-60">{h.notebook}</span>
                  <div className="truncate">{h.text}</div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {favorites.length > 0 && (
        <section className="mb-10">
          <h2 className="text-sm uppercase opacity-60 mb-3">Favorites</h2>
          {grid(favorites)}
        </section>
      )}

      {shown.length > 0 && (
        <section>
          <h2 className="text-sm uppercase opacity-60 mb-3">{needle ? 'Notebooks' : 'Recent'}</h2>
          {grid(shown)}
        </section>
      )}
    </main>
  );
}
