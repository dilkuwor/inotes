'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Template } from '@/lib/db';
import { COVER_COLORS, addPage, deleteNotebook, deletePage, getPages } from '@/lib/repo';
import { exportNotebookPDF, importPdf } from '@/lib/files';
import PageThumb from './PageThumb';
import { BackIcon, CloseIcon, DownloadIcon, FileImportIcon, MoreIcon, PlusIcon, StarIcon, TrashIcon } from './icons';

const TEMPLATES: { id: Template; label: string }[] = [
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Grid' },
  { id: 'dotted', label: 'Dotted' },
  { id: 'blank', label: 'Blank' },
];

export default function NotebookView({ notebookId }: { notebookId: string }) {
  const router = useRouter();
  const notebook = useLiveQuery(() => db.notebooks.get(notebookId), [notebookId]);
  const pages = useLiveQuery(() => getPages(notebookId), [notebookId]);
  const [template, setTemplate] = useState<Template>('lined');
  const [status, setStatus] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [menu, setMenu] = useState(false);
  const pdfRef = useRef<HTMLInputElement>(null);

  if (notebook === undefined && pages && !pages.length) {
    return (
      <div className="p-8">
        Notebook not found. <Link className="text-blue-600 underline" href="/">Back to library</Link>
      </div>
    );
  }

  const btn =
    'h-10 px-3.5 rounded-xl ring-1 ring-black/10 dark:ring-white/10 bg-white dark:bg-slate-800 text-sm font-medium flex items-center gap-2 active:scale-95 disabled:opacity-40';

  return (
    <main className="min-h-full max-w-6xl mx-auto px-6 pb-20 pt-[max(1.5rem,env(safe-area-inset-top))]" onClick={() => menu && setMenu(false)}>
      <Link href="/" className="inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 mb-4 -ml-1">
        <BackIcon size={18} /> Notebooks
      </Link>

      <header className="flex flex-wrap items-end gap-3 mb-8">
        <div className="flex-1 min-w-60">
          <input
            key={notebook?.id}
            defaultValue={notebook?.title}
            aria-label="Notebook title"
            onBlur={(e) => {
              const title = e.target.value.trim() || 'Untitled notebook';
              if (title !== notebook?.title) db.notebooks.update(notebookId, { title, updatedAt: Date.now() });
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="w-full text-3xl font-bold tracking-tight bg-transparent rounded-lg -mx-1 px-1 outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-sm text-slate-500 mt-1">
            {pages?.length ?? 0} page{pages?.length === 1 ? '' : 's'}
            {status && <span className="ml-3 text-blue-600">{status}</span>}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl overflow-hidden shadow-sm">
            <button
              className="h-10 pl-3 pr-3.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-1.5"
              onClick={async () => router.push(`/editor?id=${await addPage(notebookId, template)}`)}
            >
              <PlusIcon size={18} /> Add page
            </button>
            <select
              className="h-10 bg-blue-700 text-white text-sm px-2 border-l border-white/20"
              value={template}
              onChange={(e) => setTemplate(e.target.value as Template)}
              title="Paper"
            >
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <button className={btn} onClick={() => pdfRef.current?.click()} title="Import a PDF to annotate">
            <FileImportIcon size={18} /> Import PDF
          </button>
          <button
            className={btn}
            disabled={!pages?.length}
            title="Export notebook as PDF"
            onClick={async () => {
              setStatus('Creating PDF…');
              try {
                await exportNotebookPDF(notebookId);
                setStatus('');
              } catch (err) {
                setStatus(err instanceof Error ? err.message : 'Export failed');
              }
            }}
          >
            <DownloadIcon size={18} /> Export
          </button>
          <div className="relative">
            <button
              className={`${btn} px-2.5`}
              title="More"
              onClick={(e) => {
                e.stopPropagation();
                setMenu((m) => !m);
              }}
            >
              <MoreIcon size={18} />
            </button>
            {menu && (
              <div
                className="absolute right-0 top-12 z-20 w-64 rounded-2xl bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10 p-3 text-sm space-y-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="text-xs uppercase tracking-wide text-slate-500 px-2 pb-2">Cover color</div>
                <div className="flex flex-wrap gap-2 px-2 pb-2">
                  {COVER_COLORS.map((c) => (
                    <button
                      key={c}
                      className={`h-7 w-7 rounded-full ${notebook?.color === c ? 'outline-2 outline-offset-2 outline-blue-500' : ''}`}
                      style={{ background: c }}
                      onClick={() => db.notebooks.update(notebookId, { color: c })}
                    />
                  ))}
                </div>
                <button
                  className="flex w-full items-center gap-3 px-2 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                  onClick={() => db.notebooks.update(notebookId, { favorite: !notebook?.favorite })}
                >
                  <StarIcon size={18} className={notebook?.favorite ? 'fill-amber-400 text-amber-500' : ''} />
                  {notebook?.favorite ? 'Remove from favorites' : 'Add to favorites'}
                </button>
                <button
                  className="flex w-full items-center gap-3 px-2 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                  onClick={() => {
                    setEditMode((m) => !m);
                    setMenu(false);
                  }}
                >
                  <CloseIcon size={18} /> {editMode ? 'Done removing pages' : 'Remove pages…'}
                </button>
                <hr className="border-black/5 dark:border-white/10 my-1" />
                <button
                  className="flex w-full items-center gap-3 px-2 py-2 rounded-lg text-red-600 hover:bg-red-500/10"
                  onClick={async () => {
                    if (!confirm(`Delete “${notebook?.title}” and all its pages? This cannot be undone.`)) return;
                    await deleteNotebook(notebookId);
                    router.replace('/');
                  }}
                >
                  <TrashIcon size={18} /> Delete notebook
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {editMode && (
        <div className="mb-6 flex items-center justify-between rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300 px-4 py-2 text-sm">
          Tap ✕ on a page to remove it.
          <button className="font-semibold" onClick={() => setEditMode(false)}>
            Done
          </button>
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-6 gap-y-8">
        {pages?.map((p, i) => (
          <div key={p.id} className="relative group">
            <Link href={`/editor?id=${p.id}`} className="block transition-transform group-hover:-translate-y-1 active:scale-95">
              <PageThumb page={p} className="rounded-lg shadow-md ring-1 ring-black/10" />
            </Link>
            <div className="mt-2 text-center text-xs text-slate-500">{i + 1}</div>
            {editMode && (
              <button
                className="absolute -top-2 -right-2 h-8 w-8 grid place-items-center rounded-full bg-red-600 text-white shadow-lg"
                title="Delete page"
                onClick={async () => {
                  if (confirm(`Delete page ${i + 1}?`)) await deletePage(p.id);
                }}
              >
                <CloseIcon size={16} />
              </button>
            )}
          </div>
        ))}
        <button
          className="aspect-[3/4] rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-600 grid place-items-center text-slate-400 hover:text-blue-500 hover:border-blue-400 transition"
          onClick={async () => router.push(`/editor?id=${await addPage(notebookId, template)}`)}
          title="Add page"
        >
          <span className="flex flex-col items-center gap-1 text-sm">
            <PlusIcon size={28} /> Add page
          </span>
        </button>
      </div>

      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setStatus('Importing PDF…');
          try {
            await importPdf(notebookId, f, (done, total) => setStatus(`Importing PDF… ${done}/${total}`));
            setStatus('');
          } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Import failed');
          }
        }}
      />
    </main>
  );
}
