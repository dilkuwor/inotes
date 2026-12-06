'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { TRASH_DAYS, deleteNotebookForever, deletePageForever, getPages, purgeTrash, restoreNotebook, restorePage } from '@/lib/repo';
import PageThumb from './PageThumb';
import { NotebookCover } from './Library';
import { BackIcon, RestoreIcon, TrashIcon } from './icons';

const DAY = 86_400_000;

export default function Trash() {
  const [now, setNow] = useState(0);
  const [confirm, setConfirm] = useState<string | null>(null);
  useEffect(() => setNow(Date.now()), []);
  const data = useLiveQuery(async () => {
    const notebooks = await db.notebooks.filter((n) => !!n.deletedAt).toArray();
    const firstPages = new Map(await Promise.all(notebooks.map(async (n) => [n.id, (await getPages(n.id))[0]] as const)));
    const pages = await db.pages.filter((p) => !!p.deletedAt).toArray();
    const names = new Map((await db.notebooks.bulkGet([...new Set(pages.map((p) => p.notebookId))])).filter(Boolean).map((n) => [n!.id, n!]));
    return {
      notebooks: notebooks.sort((a, b) => b.deletedAt! - a.deletedAt!),
      firstPages,
      // Pages inside a trashed notebook are shown with the notebook.
      pages: pages.filter((p) => !names.get(p.notebookId)?.deletedAt).sort((a, b) => b.deletedAt! - a.deletedAt!),
      names,
    };
  }, []);
  const left = (t: number) => Math.max(0, Math.ceil((t + TRASH_DAYS * DAY - now) / DAY));
  const btn = 'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium ring-1 ring-black/10 dark:ring-white/15 bg-white dark:bg-slate-800';
  const empty = data && !data.notebooks.length && !data.pages.length;

  return (
    <main className="min-h-full w-full max-w-[1800px] mx-auto px-6 lg:px-10 pb-20 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <Link href="/" className="inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 mb-4 -ml-1">
        <BackIcon size={18} /> Notebooks
      </Link>
      <header className="flex flex-wrap items-end gap-3 mb-8">
        <div className="mr-auto">
          <h1 className="text-3xl font-bold tracking-tight">Trash</h1>
          <p className="text-sm text-slate-500 mt-1">Items are deleted for good after {TRASH_DAYS} days.</p>
        </div>
        {!empty &&
          (confirm === 'all' ? (
            <span className="flex items-center gap-2 text-sm">
              Delete everything in the Trash for good?
              <button className="rounded-lg px-3 py-1.5 ring-1 ring-black/10" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                className="rounded-lg px-3 py-1.5 bg-red-600 text-white font-semibold"
                onClick={async () => {
                  await purgeTrash(true);
                  setConfirm(null);
                }}
              >
                Empty Trash
              </button>
            </span>
          ) : (
            <button className="h-10 px-4 rounded-xl bg-red-600 text-white text-sm font-semibold" onClick={() => setConfirm('all')}>
              Empty Trash
            </button>
          ))}
      </header>

      {empty && (
        <div className="flex flex-col items-center text-center py-24 text-slate-500">
          <TrashIcon size={40} />
          <p className="mt-4">The Trash is empty.</p>
        </div>
      )}

      {!!data?.notebooks.length && (
        <section className="mb-12">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">Notebooks</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-8">
            {data.notebooks.map((nb) => (
              <div key={nb.id}>
                <NotebookCover nb={nb} firstPage={data.firstPages.get(nb.id)} className="opacity-70" />
                <div className="mt-3 font-semibold text-sm line-clamp-2">{nb.title}</div>
                <div className="text-xs text-slate-500 mb-2">{left(nb.deletedAt!)} days left</div>
                <div className="flex flex-wrap gap-1.5">
                  <button className={btn} onClick={() => restoreNotebook(nb.id)}>
                    <RestoreIcon size={14} /> Restore
                  </button>
                  {confirm === nb.id ? (
                    <button className={`${btn} !bg-red-600 text-white`} onClick={() => deleteNotebookForever(nb.id)}>
                      Confirm delete
                    </button>
                  ) : (
                    <button className={`${btn} text-red-600`} onClick={() => setConfirm(nb.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {!!data?.pages.length && (
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">Pages</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-8">
            {data.pages.map((p) => (
              <div key={p.id}>
                <PageThumb page={p} className="rounded-lg shadow-md ring-1 ring-black/10 opacity-70" />
                <div className="mt-2 text-xs text-slate-500 truncate">From “{data.names.get(p.notebookId)?.title ?? 'deleted notebook'}”</div>
                <div className="text-xs text-slate-500 mb-2">{left(p.deletedAt!)} days left</div>
                <div className="flex flex-wrap gap-1.5">
                  <button className={btn} onClick={() => restorePage(p.id)}>
                    <RestoreIcon size={14} /> Restore
                  </button>
                  {confirm === p.id ? (
                    <button className={`${btn} !bg-red-600 text-white`} onClick={() => deletePageForever(p.id)}>
                      Confirm delete
                    </button>
                  ) : (
                    <button className={`${btn} text-red-600`} onClick={() => setConfirm(p.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
