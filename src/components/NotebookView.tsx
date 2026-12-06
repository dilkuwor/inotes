'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Page, type Template } from '@/lib/db';
import {
  COVER_COLORS,
  addPage,
  duplicateNotebook,
  duplicatePage,
  getPages,
  moveNotebook,
  movePage,
  reorderPages,
  setNotebookTags,
  setPageTags,
  trashNotebook,
  trashPage,
} from '@/lib/repo';
import { exportNotebookPDF, importPdf } from '@/lib/files';
import { aiBlocker, makeFlashcards, summarizePages, transcribePage } from '@/lib/ai';
import { useSync } from '@/lib/sync';
import { TEMPLATES } from '@/lib/templates';
import PageThumb from './PageThumb';
import { Dialog, FolderPicker, TagEditor, menuItem } from './Library';
import { moveTo, useSortable } from './useSortable';
import ShareDialog from './ShareDialog';
import {
  BackIcon,
  BookIcon,
  CopyIcon,
  DownloadIcon,
  FileImportIcon,
  FolderIcon,
  MoreIcon,
  PlusIcon,
  ShareIcon,
  SparkleIcon,
  StarIcon,
  TagIcon,
  TextIcon,
  TrashIcon,
} from './icons';


type Dlg =
  | null
  | { kind: 'folder' }
  | { kind: 'tags' }
  | { kind: 'pageTags'; page: Page }
  | { kind: 'movePage'; page: Page }
  | { kind: 'share' }
  | { kind: 'summary'; text: string }
  | { kind: 'cards'; cards: { question: string; answer: string }[] }
  | { kind: 'text'; page: Page; text: string };

function Flashcards({ cards }: { cards: { question: string; answer: string }[] }) {
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  if (!cards.length) return <p className="text-slate-500">No flashcards could be made from these pages.</p>;
  const c = cards[i];
  const go = (d: number) => {
    setFlipped(false);
    setI((i + d + cards.length) % cards.length);
  };
  return (
    <div>
      <button
        className={`w-full min-h-48 rounded-2xl p-6 text-center text-base grid place-items-center transition ${flipped ? 'bg-emerald-500/10' : 'bg-blue-500/10'}`}
        onClick={() => setFlipped((f) => !f)}
      >
        <span>
          <span className="block text-xs uppercase tracking-wider text-slate-500 mb-2">{flipped ? 'Answer' : 'Question'}</span>
          {flipped ? c.answer : c.question}
        </span>
      </button>
      <div className="flex items-center justify-between mt-4">
        <button className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 px-3 py-1.5" onClick={() => go(-1)}>
          ← Back
        </button>
        <span className="text-slate-500">
          {i + 1} / {cards.length} · tap the card to flip
        </span>
        <button className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 px-3 py-1.5" onClick={() => go(1)}>
          Next →
        </button>
      </div>
    </div>
  );
}

export default function NotebookView({ notebookId }: { notebookId: string }) {
  const router = useRouter();
  const sync = useSync();
  const notebook = useLiveQuery(() => db.notebooks.get(notebookId), [notebookId]);
  const pages = useLiveQuery(() => getPages(notebookId), [notebookId]);
  const folders = useLiveQuery(() => db.folders.toArray(), []) ?? [];
  const notebooks = useLiveQuery(() => db.notebooks.filter((n) => !n.deletedAt).toArray(), []) ?? [];
  const allTags = [...new Set(notebooks.flatMap((n) => n.tags ?? []))].sort();
  const texts = useLiveQuery(async () => new Set((await db.pageText.toArray()).map((t) => t.pageId)), []);
  const [template, setTemplate] = useState<Template>('lined');
  const [status, setStatus] = useState('');
  const [menu, setMenu] = useState(false);
  const [pageMenu, setPageMenu] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dlg>(null);
  const pdfRef = useRef<HTMLInputElement>(null);

  const ids = (pages ?? []).map((p) => p.id);
  const sortable = useSortable(ids, {
    enabled: true,
    onDrop: (id, t) => {
      if (t.dropId) return;
      reorderPages(moveTo(ids, id, t.index));
    },
  });

  if (notebook === undefined && pages && !pages.length) {
    return (
      <div className="p-8">
        Notebook not found.{' '}
        <Link className="text-blue-600 underline" href="/">
          Back to library
        </Link>
      </div>
    );
  }

  const withStatus = async (label: string, fn: () => Promise<void>) => {
    setStatus(label);
    try {
      await fn();
      setStatus('');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Something went wrong');
    }
  };

  const aiAction = (fn: () => Promise<void>, label: string) => {
    const blocked = aiBlocker();
    if (blocked) {
      setStatus(blocked);
      return;
    }
    withStatus(label, fn);
  };

  const btn =
    'h-10 px-3.5 rounded-xl ring-1 ring-black/10 dark:ring-white/10 bg-white dark:bg-slate-800 text-sm font-medium flex items-center gap-2 active:scale-95 disabled:opacity-40';
  const folder = folders.find((f) => f.id === notebook?.folderId);

  return (
    <main className="min-h-full max-w-6xl mx-auto px-6 pb-20 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <Link href={folder ? `/?folder=${folder.id}` : '/'} className="inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 mb-4 -ml-1">
        <BackIcon size={18} /> {folder?.name ?? 'Notebooks'}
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
            {!!notebook?.tags?.length && (
              <button className="ml-3 text-blue-600 dark:text-blue-400" onClick={() => setDialog({ kind: 'tags' })}>
                {notebook.tags.map((t) => `#${t}`).join(' ')}
              </button>
            )}
            {status && <span className="ml-3 text-blue-600">{status}</span>}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <button className={btn} disabled={!pages?.length} title="Export notebook as PDF" onClick={() => withStatus('Creating PDF…', () => exportNotebookPDF(notebookId))}>
            <DownloadIcon size={18} /> Export
          </button>
          {sync.ai && (
            <button
              className={btn}
              disabled={!pages?.length}
              title="Summarize this notebook with AI"
              onClick={() =>
                aiAction(async () => {
                  const text = await summarizePages(ids, notebook?.title ?? '');
                  setDialog({ kind: 'summary', text });
                }, 'Summarizing…')
              }
            >
              <SparkleIcon size={18} /> Summarize
            </button>
          )}
          <div className="relative">
            <button className={`${btn} px-2.5`} title="More" onClick={() => setMenu((m) => !m)}>
              <MoreIcon size={18} />
            </button>
            {menu && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
                <div
                  className="absolute right-0 top-12 z-30 w-64 rounded-2xl bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10 p-3 text-sm space-y-0.5"
                  onClick={() => setMenu(false)}
                >
                  <div className="text-xs uppercase tracking-wide text-slate-500 px-2 pb-2">Cover color</div>
                  <div className="flex flex-wrap gap-2 px-2 pb-2" onClick={(e) => e.stopPropagation()}>
                    {COVER_COLORS.map((c) => (
                      <button
                        key={c}
                        className={`h-7 w-7 rounded-full ${notebook?.color === c ? 'outline-2 outline-offset-2 outline-blue-500' : ''}`}
                        style={{ background: c }}
                        onClick={() => db.notebooks.update(notebookId, { color: c })}
                      />
                    ))}
                  </div>
                  <button className={menuItem} onClick={() => db.notebooks.update(notebookId, { favorite: !notebook?.favorite })}>
                    <StarIcon size={18} className={notebook?.favorite ? 'fill-amber-400 text-amber-500' : ''} />
                    {notebook?.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  </button>
                  <button className={menuItem} onClick={() => setDialog({ kind: 'folder' })}>
                    <FolderIcon size={18} /> Move to folder…
                  </button>
                  <button className={menuItem} onClick={() => setDialog({ kind: 'tags' })}>
                    <TagIcon size={18} /> Tags…
                  </button>
                  <button
                    className={menuItem}
                    onClick={async () => {
                      const id = await duplicateNotebook(notebookId);
                      if (id) router.push(`/notebook?id=${id}`);
                    }}
                  >
                    <CopyIcon size={18} /> Duplicate notebook
                  </button>
                  {sync.configured && (
                    <button className={menuItem} onClick={() => setDialog({ kind: 'share' })}>
                      <ShareIcon size={18} /> Share read-only link…
                    </button>
                  )}
                  {sync.ai && (
                    <button
                      className={menuItem}
                      disabled={!pages?.length}
                      onClick={() =>
                        aiAction(async () => {
                          const cards = await makeFlashcards(ids, notebook?.title ?? '');
                          setDialog({ kind: 'cards', cards });
                        }, 'Making flashcards…')
                      }
                    >
                      <SparkleIcon size={18} /> Flashcards from this notebook
                    </button>
                  )}
                  <hr className="border-black/5 dark:border-white/10 my-1" />
                  <button
                    className={`${menuItem} text-red-600`}
                    onClick={async () => {
                      await trashNotebook(notebookId);
                      router.replace(folder ? `/?folder=${folder.id}` : '/');
                    }}
                  >
                    <TrashIcon size={18} /> Move to Trash
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-6 gap-y-8">
        {pages?.map((p, i) => {
          const before = sortable.dragId && sortable.overIndex === i;
          const after = sortable.dragId && sortable.overIndex === pages.length && i === pages.length - 1;
          return (
            <div key={p.id} className="relative group" {...sortable.itemProps(p.id)}>
              {before && <div className="absolute -left-3.5 top-0 bottom-8 w-1 rounded bg-blue-500" />}
              {after && <div className="absolute -right-3.5 top-0 bottom-8 w-1 rounded bg-blue-500" />}
              <Link
                href={`/editor?id=${p.id}`}
                draggable={false}
                className={`block transition-transform group-hover:-translate-y-1 active:scale-95 ${sortable.dragId === p.id ? 'opacity-30' : ''}`}
              >
                <PageThumb page={p} className="rounded-lg shadow-md ring-1 ring-black/10" />
              </Link>
              <div className="mt-2 flex items-center justify-center gap-1 text-xs text-slate-500">
                <span>{i + 1}</span>
                {!!p.tags?.length && <span className="text-blue-600 dark:text-blue-400 truncate">{p.tags.map((t) => `#${t}`).join(' ')}</span>}
                {texts?.has(p.id) && <span title="Handwriting is searchable">· Aa</span>}
              </div>
              <button
                className="absolute top-2 right-2 h-8 w-8 grid place-items-center rounded-full bg-white/90 dark:bg-slate-700/90 shadow ring-1 ring-black/10 opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100"
                title="Page options"
                onClick={() => setPageMenu(pageMenu === p.id ? null : p.id)}
              >
                <MoreIcon size={16} />
              </button>
              {pageMenu === p.id && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setPageMenu(null)} />
                  <div
                    className="absolute right-0 top-11 z-30 w-56 rounded-2xl bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10 p-2 text-sm"
                    onClick={() => setPageMenu(null)}
                  >
                    <button className={menuItem} onClick={() => duplicatePage(p.id)}>
                      <CopyIcon size={18} /> Duplicate page
                    </button>
                    <button className={menuItem} onClick={() => setDialog({ kind: 'movePage', page: p })}>
                      <BookIcon size={18} /> Move to notebook…
                    </button>
                    <button className={menuItem} onClick={() => setDialog({ kind: 'pageTags', page: p })}>
                      <TagIcon size={18} /> Tags…
                    </button>
                    {sync.ai && (
                      <button
                        className={menuItem}
                        onClick={() =>
                          aiAction(async () => {
                            const text = await transcribePage(p.id);
                            setDialog({ kind: 'text', page: p, text });
                          }, 'Reading handwriting…')
                        }
                      >
                        <TextIcon size={18} /> Read handwriting
                      </button>
                    )}
                    <hr className="border-black/5 dark:border-white/10 my-1" />
                    <button className={`${menuItem} text-red-600`} onClick={() => trashPage(p.id)}>
                      <TrashIcon size={18} /> Move to Trash
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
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
      {!!pages && pages.length > 1 && <p className="text-xs text-slate-400 mt-6 text-center">Hold a page to drag it to a new position.</p>}

      {sortable.dragId && sortable.pos && pages && (
        <div className="fixed z-50 pointer-events-none w-28 -translate-x-1/2 -translate-y-1/2 rotate-3 opacity-90" style={{ left: sortable.pos.x, top: sortable.pos.y }}>
          <PageThumb page={pages.find((p) => p.id === sortable.dragId)!} className="rounded-lg shadow-2xl ring-1 ring-black/10" />
        </div>
      )}

      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          withStatus('Importing PDF…', () => importPdf(notebookId, f, (done, total) => setStatus(`Importing PDF… ${done}/${total}`)));
        }}
      />

      {dialog?.kind === 'folder' && (
        <Dialog title="Move to folder" onClose={() => setDialog(null)}>
          <FolderPicker
            folders={folders}
            value={notebook?.folderId}
            onPick={(id) => {
              moveNotebook(notebookId, id);
              setDialog(null);
            }}
          />
        </Dialog>
      )}
      {dialog?.kind === 'tags' && (
        <Dialog title="Notebook tags" onClose={() => setDialog(null)}>
          <TagEditor
            tags={notebook?.tags ?? []}
            all={allTags}
            onSave={(t) => {
              setNotebookTags(notebookId, t);
              setDialog(null);
            }}
          />
        </Dialog>
      )}
      {dialog?.kind === 'pageTags' && (
        <Dialog title="Page tags" onClose={() => setDialog(null)}>
          <TagEditor
            tags={dialog.page.tags ?? []}
            all={allTags}
            onSave={(t) => {
              setPageTags(dialog.page.id, t);
              setDialog(null);
            }}
          />
        </Dialog>
      )}
      {dialog?.kind === 'movePage' && (
        <Dialog title="Move page to…" onClose={() => setDialog(null)}>
          <div className="max-h-72 overflow-y-auto -mx-2">
            {notebooks
              .filter((n) => n.id !== notebookId)
              .sort((a, b) => a.title.localeCompare(b.title))
              .map((n) => (
                <button
                  key={n.id}
                  className={menuItem}
                  onClick={() => {
                    movePage(dialog.page.id, n.id);
                    setDialog(null);
                  }}
                >
                  <span className="h-4 w-3 rounded-sm" style={{ background: n.color }} /> {n.title}
                </button>
              ))}
            {notebooks.length < 2 && <p className="px-2 text-slate-500">Create another notebook first.</p>}
          </div>
        </Dialog>
      )}
      {dialog?.kind === 'share' && <ShareDialog notebookId={notebookId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'summary' && (
        <Dialog title="Summary" onClose={() => setDialog(null)}>
          <div className="whitespace-pre-wrap max-h-[60vh] overflow-y-auto leading-relaxed">{dialog.text}</div>
          <div className="flex justify-end gap-2 mt-4">
            <button className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 px-3 py-1.5" onClick={() => navigator.clipboard?.writeText(dialog.text)}>
              Copy
            </button>
          </div>
        </Dialog>
      )}
      {dialog?.kind === 'cards' && (
        <Dialog title="Flashcards" onClose={() => setDialog(null)}>
          <Flashcards cards={dialog.cards} />
        </Dialog>
      )}
      {dialog?.kind === 'text' && (
        <Dialog title="Handwriting" onClose={() => setDialog(null)}>
          <p className="text-xs text-slate-500 mb-2">Saved for search. You can now find this page by searching its words.</p>
          <div className="whitespace-pre-wrap max-h-[60vh] overflow-y-auto rounded-xl bg-slate-500/10 p-3">{dialog.text || '(No text found.)'}</div>
          <div className="flex justify-end mt-4">
            <button className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 px-3 py-1.5" onClick={() => navigator.clipboard?.writeText(dialog.text)}>
              Copy
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
