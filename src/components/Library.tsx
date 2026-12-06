'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Notebook, type Page } from '@/lib/db';
import { createNotebook } from '@/lib/repo';
import { exportBackup, importBackup } from '@/lib/files';
import { setSettings, useSettings } from '@/lib/settings';
import PageThumb from './PageThumb';
import { BookIcon, CloseIcon, PlusIcon, SearchIcon, SettingsIcon, StarIcon } from './icons';

type Sort = 'recent' | 'name';

function timeAgo(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function NotebookCover({ nb, firstPage, className = '' }: { nb: Notebook; firstPage?: Page; className?: string }) {
  return (
    <div className={`relative aspect-[3/4] rounded-r-xl rounded-l-md overflow-hidden shadow-md ring-1 ring-black/10 bg-white ${className}`}>
      {firstPage && <PageThumb page={firstPage} scale={0.25} className="absolute inset-0 w-full h-full" />}
      <div className="absolute left-0 top-0 bottom-0 w-3" style={{ background: nb.color }} />
      <div className="absolute left-3 top-0 bottom-0 w-px bg-black/10" />
    </div>
  );
}

function NotebookCard({ nb, pageCount, firstPage }: { nb: Notebook; pageCount: number; firstPage?: Page }) {
  return (
    <Link href={`/notebook?id=${nb.id}`} className="group block">
      <div className="relative transition-transform group-hover:-translate-y-1 group-active:scale-95">
        <NotebookCover nb={nb} firstPage={firstPage} />
        <button
          className={`absolute top-2 right-2 h-8 w-8 grid place-items-center rounded-full backdrop-blur bg-white/80 shadow-sm ${
            nb.favorite ? 'text-amber-500' : 'text-slate-400 opacity-0 group-hover:opacity-100'
          }`}
          title={nb.favorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={(e) => {
            e.preventDefault();
            db.notebooks.update(nb.id, { favorite: !nb.favorite });
          }}
        >
          <StarIcon size={16} className={nb.favorite ? 'fill-current' : ''} />
        </button>
      </div>
      <div className="mt-3 px-0.5">
        <div className="font-semibold text-sm leading-snug line-clamp-2">{nb.title}</div>
        <div className="text-xs text-slate-500 mt-0.5">
          {pageCount} page{pageCount === 1 ? '' : 's'} · {timeAgo(nb.updatedAt)}
        </div>
      </div>
    </Link>
  );
}

export default function Library() {
  const router = useRouter();
  const settings = useSettings();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [showSettings, setShowSettings] = useState(false);
  const [busy, setBusy] = useState('');
  const restoreRef = useRef<HTMLInputElement>(null);

  const notebooks = useLiveQuery(() => db.notebooks.orderBy('updatedAt').reverse().toArray(), []);
  const pageInfo = useLiveQuery(async () => {
    const counts = new Map<string, number>();
    const first = new Map<string, Page>();
    await db.pages.each((p) => {
      counts.set(p.notebookId, (counts.get(p.notebookId) ?? 0) + 1);
      const f = first.get(p.notebookId);
      if (!f || p.order < f.order) first.set(p.notebookId, p);
    });
    return { counts, first };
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

  let shown = (notebooks ?? []).filter((n) => !needle || n.title.toLowerCase().includes(needle));
  if (sort === 'name') shown = [...shown].sort((a, b) => a.title.localeCompare(b.title));
  const favorites = shown.filter((n) => n.favorite);

  const newNotebook = async () => {
    const { pageId } = await createNotebook();
    router.push(`/editor?id=${pageId}`);
  };

  const grid = (list: Notebook[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-8">
      {list.map((nb) => (
        <NotebookCard key={nb.id} nb={nb} pageCount={pageInfo?.counts.get(nb.id) ?? 0} firstPage={pageInfo?.first.get(nb.id)} />
      ))}
    </div>
  );

  const sectionTitle = 'text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4';

  return (
    <main className="min-h-full max-w-6xl mx-auto px-6 pb-20 pt-[max(2rem,env(safe-area-inset-top))]">
      <header className="flex flex-wrap items-center gap-3 mb-8">
        <div className="mr-auto">
          <h1 className="text-3xl font-bold tracking-tight">Notebooks</h1>
          {notebooks && notebooks.length > 0 && (
            <p className="text-sm text-slate-500 mt-0.5">
              {notebooks.length} notebook{notebooks.length === 1 ? '' : 's'}
            </p>
          )}
        </div>
        <label className="relative flex items-center">
          <SearchIcon size={16} className="absolute left-3 text-slate-400 pointer-events-none" />
          <input
            type="search"
            placeholder="Search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-56 h-10 rounded-xl bg-white dark:bg-slate-800 ring-1 ring-black/10 dark:ring-white/10 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
          />
        </label>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          className="h-10 rounded-xl bg-white dark:bg-slate-800 ring-1 ring-black/10 dark:ring-white/10 px-3 text-sm"
          title="Sort"
        >
          <option value="recent">Recent</option>
          <option value="name">Name</option>
        </select>
        <button
          className={`h-10 w-10 grid place-items-center rounded-xl ring-1 ring-black/10 dark:ring-white/10 bg-white dark:bg-slate-800 ${showSettings ? 'text-blue-600' : ''}`}
          onClick={() => setShowSettings((s) => !s)}
          title="Settings"
        >
          <SettingsIcon size={18} />
        </button>
        <button className="h-10 pl-3 pr-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-1.5 shadow-sm active:scale-95" onClick={newNotebook}>
          <PlusIcon size={18} /> New notebook
        </button>
      </header>

      {showSettings && (
        <section className="mb-10 rounded-2xl ring-1 ring-black/10 dark:ring-white/10 bg-white dark:bg-slate-800 p-5 text-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold">Settings</h2>
            <button className="h-8 w-8 grid place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10" onClick={() => setShowSettings(false)}>
              <CloseIcon size={16} />
            </button>
          </div>
          <div className="divide-y divide-black/5 dark:divide-white/10">
            <label className="flex items-center justify-between gap-4 py-3">
              Appearance
              <select
                className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 bg-transparent px-2 py-1"
                value={settings.theme}
                onChange={(e) => setSettings({ theme: e.target.value as typeof settings.theme })}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-4 py-3">
              <span>
                Draw with finger
                <span className="block text-xs text-slate-500">For when you don’t have an Apple Pencil</span>
              </span>
              <input type="checkbox" checked={settings.fingerDraw} onChange={(e) => setSettings({ fingerDraw: e.target.checked })} />
            </label>
            <div className="flex flex-wrap items-center gap-2 py-3">
              <span className="mr-auto">
                Backup
                <span className="block text-xs text-slate-500">Notes are stored only on this device — back up regularly.</span>
              </span>
              <button className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 px-3 py-1.5" onClick={() => exportBackup()}>
                Export backup
              </button>
              <button className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 px-3 py-1.5" onClick={() => restoreRef.current?.click()}>
                Restore…
              </button>
              {busy && <span className="w-full text-right text-slate-500">{busy}</span>}
            </div>
          </div>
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

      {notebooks && notebooks.length === 0 && (
        <div className="flex flex-col items-center text-center py-24">
          <div className="h-20 w-20 rounded-3xl bg-blue-600/10 text-blue-600 grid place-items-center mb-6">
            <BookIcon size={40} />
          </div>
          <h2 className="text-xl font-semibold mb-2">Your first notebook is one tap away</h2>
          <p className="text-slate-500 max-w-sm mb-6">
            Write naturally with Apple Pencil, rest your palm on the screen, and scroll with your finger.
          </p>
          <button className="h-11 px-5 rounded-xl bg-blue-600 text-white font-semibold flex items-center gap-2 active:scale-95" onClick={newNotebook}>
            <PlusIcon size={18} /> New notebook
          </button>
        </div>
      )}

      {needle && !!textHits?.length && (
        <section className="mb-12">
          <h2 className={sectionTitle}>In your notes</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {textHits.map((h) => (
              <li key={h.id}>
                <Link
                  href={`/editor?id=${h.pageId}`}
                  className="block rounded-xl bg-white dark:bg-slate-800 px-4 py-3 ring-1 ring-black/5 dark:ring-white/10 hover:ring-blue-500"
                >
                  <span className="text-xs text-slate-500">{h.notebook}</span>
                  <div className="truncate text-sm">{h.text}</div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {needle && notebooks && !shown.length && !textHits?.length && (
        <p className="text-center text-slate-500 py-16">Nothing matches “{q}”.</p>
      )}

      {favorites.length > 0 && !needle && (
        <section className="mb-12">
          <h2 className={sectionTitle}>Favorites</h2>
          {grid(favorites)}
        </section>
      )}

      {shown.length > 0 && (
        <section>
          <h2 className={sectionTitle}>{needle ? 'Notebooks' : sort === 'recent' ? 'Recent' : 'All notebooks'}</h2>
          {grid(shown)}
        </section>
      )}
    </main>
  );
}
