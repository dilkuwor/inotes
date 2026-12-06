'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Template } from '@/lib/db';
import { COVER_COLORS, addPage, deleteNotebook, deletePage, getPages } from '@/lib/repo';
import { exportNotebookPDF, importPdf } from '@/lib/files';
import PageThumb from './PageThumb';

const TEMPLATES: Template[] = ['lined', 'grid', 'dotted', 'blank'];

export default function NotebookView({ notebookId }: { notebookId: string }) {
  const router = useRouter();
  const notebook = useLiveQuery(() => db.notebooks.get(notebookId), [notebookId]);
  const pages = useLiveQuery(() => getPages(notebookId), [notebookId]);
  const [template, setTemplate] = useState<Template>('lined');
  const [status, setStatus] = useState('');
  const [editMode, setEditMode] = useState(false);
  const pdfRef = useRef<HTMLInputElement>(null);

  if (notebook === null || (notebook === undefined && pages && !pages.length)) {
    return (
      <div className="p-8">
        Notebook not found. <Link className="text-blue-600 underline" href="/">Back to library</Link>
      </div>
    );
  }

  const btn = 'h-10 px-3 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-800 text-sm active:scale-95 disabled:opacity-40';

  return (
    <main className="min-h-full max-w-5xl mx-auto px-5 pb-16 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <header className="flex flex-wrap items-center gap-2 mb-6">
        <Link href="/" className="h-10 px-2 grid place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
          ‹ Library
        </Link>
        <input
          key={notebook?.id}
          defaultValue={notebook?.title}
          onBlur={(e) => {
            const title = e.target.value.trim() || 'Untitled notebook';
            if (title !== notebook?.title) db.notebooks.update(notebookId, { title, updatedAt: Date.now() });
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="text-2xl font-bold bg-transparent rounded-md px-1 flex-1 min-w-40 focus:outline-2 focus:outline-blue-500"
        />
        <div className="flex gap-1">
          {COVER_COLORS.map((c) => (
            <button
              key={c}
              title="Cover color"
              className={`h-6 w-6 rounded-full ${notebook?.color === c ? 'ring-2 ring-offset-2 ring-blue-500' : ''}`}
              style={{ background: c }}
              onClick={() => db.notebooks.update(notebookId, { color: c })}
            />
          ))}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 mb-8">
        <select className={btn} value={template} onChange={(e) => setTemplate(e.target.value as Template)}>
          {TEMPLATES.map((t) => (
            <option key={t} value={t}>
              {t[0].toUpperCase() + t.slice(1)} paper
            </option>
          ))}
        </select>
        <button className={btn} onClick={async () => router.push(`/editor?id=${await addPage(notebookId, template)}`)}>
          ＋ Add page
        </button>
        <button className={btn} onClick={() => pdfRef.current?.click()}>
          📄 Import PDF
        </button>
        <button
          className={btn}
          disabled={!pages?.length}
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
          ⬇️ Export PDF
        </button>
        <button className={`${btn} ${editMode ? 'ring-1 ring-blue-500' : ''}`} onClick={() => setEditMode((m) => !m)}>
          {editMode ? 'Done' : 'Edit pages'}
        </button>
        <button
          className={`${btn} text-red-600`}
          onClick={async () => {
            if (!confirm(`Delete “${notebook?.title}” and all its pages? This cannot be undone.`)) return;
            await deleteNotebook(notebookId);
            router.replace('/');
          }}
        >
          Delete notebook
        </button>
        <span className="text-sm opacity-70">{status}</span>
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-6">
        {pages?.map((p, i) => (
          <div key={p.id} className="relative">
            <Link href={`/editor?id=${p.id}`} className="block active:scale-95 transition-transform">
              <PageThumb page={p} />
            </Link>
            <div className="mt-1 text-center text-xs opacity-60">{i + 1}</div>
            {editMode && (
              <button
                className="absolute -top-2 -right-2 h-7 w-7 rounded-full bg-red-600 text-white text-sm shadow"
                title="Delete page"
                onClick={async () => {
                  if (confirm(`Delete page ${i + 1}?`)) await deletePage(p.id);
                }}
              >
                ✕
              </button>
            )}
          </div>
        ))}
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
