'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Page, type Template } from '@/lib/db';
import {
  COVER_COLORS,
  addPage,
  addPageTags,
  addSection,
  movePages,
  movePagesToSection,
  moveSection,
  reorderAfterDrag,
  removeSection,
  startSection,
  trashPages,
  updateSection,
  duplicateNotebook,
  duplicatePage,
  getPages,
  moveNotebook,
  movePage,
  setNotebookTags,
  setPageTags,
  trashNotebook,
  trashPage,
} from '@/lib/repo';
import { exportNotebookPDF, importPdf } from '@/lib/files';
import { aiBlocker, makeFlashcards, summarizePages, transcribePage } from '@/lib/ai';
import { useSync } from '@/lib/sync';
import { TEMPLATES } from '@/lib/templates';
import { SECTION_COLORS, hasSections, sectionsOf } from '@/lib/sections';
import { useAccent } from '@/lib/accent';
import PageThumb from './PageThumb';
import { Dialog, FolderPicker, TagEditor, menuItem } from './Library';
import { moveTo, useSortable } from './useSortable';
import ShareDialog from './ShareDialog';
import {
  BackIcon,
  BookIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FileImportIcon,
  FolderIcon,
  MoreIcon,
  PlusIcon,
  SectionIcon,
  SelectIcon,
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
  | { kind: 'movePages'; ids: string[] }
  | { kind: 'pickSection'; ids: string[] }
  | { kind: 'bulkTags'; ids: string[] }
  | { kind: 'section'; page?: Page; rename?: boolean }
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

function SectionDialog({ title, initial, onSave, onClose }: { title: string; initial: string; onSave: (name: string) => void; onClose: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(v);
          onClose();
        }}
      >
        <input
          autoFocus
          value={v}
          placeholder="e.g. Chapter 1, Lab, Meetings"
          onChange={(e) => setV(e.target.value)}
          className="w-full rounded-lg ring-1 ring-black/10 dark:ring-white/20 bg-transparent px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="flex justify-end mt-4">
          <button className="rounded-lg bg-blue-600 text-white font-semibold px-4 py-2">Save</button>
        </div>
      </form>
    </Dialog>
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
  const [secMenu, setSecMenu] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pdfRef = useRef<HTMLInputElement>(null);

  const ids = (pages ?? []).map((p) => p.id);
  const sortable = useSortable(ids, {
    enabled: !selecting,
    onDrop: (id, t) => {
      if (t.dropId) return;
      reorderAfterDrag(notebookId, moveTo(ids, id, t.index), id);
    },
  });
  useAccent(folders.find((f) => f.id === notebook?.folderId)?.color ?? notebook?.color);
  const sections = sectionsOf(pages ?? []);
  const sectioned = hasSections(pages ?? []);
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const togglePick = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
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

  const bulkBtn = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40';
  /** Picked pages in notebook order. */
  const ordered = () => ids.filter((id) => picked.has(id));
  const btn =
    'h-10 px-3.5 rounded-xl ring-1 ring-black/10 dark:ring-white/10 bg-white dark:bg-slate-800 text-sm font-medium flex items-center gap-2 active:scale-95 disabled:opacity-40';
  const folder = folders.find((f) => f.id === notebook?.folderId);

  return (
    <main className="min-h-full w-full max-w-[1800px] mx-auto px-6 lg:px-10 pb-20 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <Link href={folder ? `/?folder=${folder.id}` : '/'} className="inline-flex items-center gap-1.5 text-sm text-blue-600 dark:text-blue-400 mb-4 -ml-1">
        <BackIcon size={18} />
        {folder && <span className="h-2.5 w-2.5 rounded-full" style={{ background: folder.color ?? '#94a3b8' }} />}
        {folder?.name ?? 'All notebooks'}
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
            className="display w-full text-3xl font-bold tracking-tight bg-transparent rounded-lg -mx-1 px-1 outline-none focus:ring-2 focus:ring-blue-500"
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
          <button className={btn} onClick={() => setDialog({ kind: 'section' })} title="Add a section (like a tab in a ring binder)">
            <SectionIcon size={18} /> Section
          </button>
          <button className={`${btn} ${selecting ? 'text-blue-600 ring-blue-500' : ''}`} onClick={() => (selecting ? stopSelecting() : setSelecting(true))} title="Select pages">
            <SelectIcon size={18} /> Select
          </button>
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
                    <StarIcon size={18} filled={notebook?.favorite} className={notebook?.favorite ? 'text-amber-500' : ''} />
                    {notebook?.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  </button>
                  <button className={menuItem} onClick={() => setDialog({ kind: 'folder' })}>
                    <FolderIcon size={18} /> Move to subject…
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

      {sectioned && (
        <nav className="flex flex-wrap gap-2 mb-8 text-sm">
          {sections.map((sec) =>
            sec.startId ? (
              <a
                key={sec.startId}
                href={`#sec-${sec.startId}`}
                className="inline-flex items-center gap-2 rounded-full px-3 py-1 ring-1 ring-black/10 dark:ring-white/15 bg-white dark:bg-slate-800 hover:ring-blue-500"
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: sec.color }} />
                {sec.name}
                <span className="text-slate-400">{sec.pages.length}</span>
              </a>
            ) : null,
          )}
        </nav>
      )}

      {sections.map((sec, si) => {
        const first = pages!.indexOf(sec.pages[0]);
        const last = sec.pages.at(-1)!;
        return (
          <section key={sec.startId ?? 'lead'} id={sec.startId ? `sec-${sec.startId}` : undefined} className="mb-10 scroll-mt-6">
            {sec.startId && (
              <header className="relative flex items-center gap-3 mb-5 pb-2 border-b-2" style={{ borderColor: sec.color }}>
                <span className="h-4 w-4 rounded" style={{ background: sec.color }} />
                <h2 className="display text-lg font-semibold truncate">{sec.name}</h2>
                <span className="text-sm text-slate-400">
                  {sec.pages.length} page{sec.pages.length === 1 ? '' : 's'}
                </span>
                <button className="ml-auto h-8 w-8 grid place-items-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10" title="Section options" onClick={() => setSecMenu(secMenu === sec.startId ? null : sec.startId!)}>
                  <MoreIcon size={16} />
                </button>
                {secMenu === sec.startId && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setSecMenu(null)} />
                    <div
                      className="absolute right-0 top-10 z-30 w-60 rounded-2xl bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10 p-2 text-sm"
                      onClick={() => setSecMenu(null)}
                    >
                      <div className="flex flex-wrap gap-1.5 px-2 py-2" onClick={(e) => e.stopPropagation()}>
                        {SECTION_COLORS.map((c) => (
                          <button
                            key={c}
                            title="Section color"
                            className={`h-6 w-6 rounded-full ${sec.color === c ? 'outline-2 outline-offset-2 outline-blue-500' : ''}`}
                            style={{ background: c }}
                            onClick={() => {
                              updateSection(sec.startId!, { color: c });
                              setSecMenu(null);
                            }}
                          />
                        ))}
                      </div>
                      <button className={menuItem} onClick={() => setDialog({ kind: 'section', page: sec.pages[0], rename: true })}>
                        Rename…
                      </button>
                      <button className={menuItem} onClick={async () => router.push(`/editor?id=${await addPage(notebookId, template, undefined, last.id)}`)}>
                        <PlusIcon size={18} /> Add page to this section
                      </button>
                      <button className={menuItem} disabled={si === 0 || !sections[si - 1].startId} onClick={() => moveSection(notebookId, sec.startId!, -1)}>
                        Move section up
                      </button>
                      <button className={menuItem} disabled={si === sections.length - 1} onClick={() => moveSection(notebookId, sec.startId!, 1)}>
                        Move section down
                      </button>
                      <hr className="border-black/5 dark:border-white/10 my-1" />
                      <button className={`${menuItem} text-red-600`} onClick={() => removeSection(sec.startId!)}>
                        Remove section (keeps its pages)
                      </button>
                    </div>
                  </>
                )}
              </header>
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-6 gap-y-8">
              {sec.pages.map((p, k) => {
                const i = first + k;
                const before = sortable.dragId && sortable.overIndex === i;
                const after = sortable.dragId && sortable.overIndex === pages!.length && i === pages!.length - 1;
                const isPicked = picked.has(p.id);
                return (
                  <div key={p.id} className="relative group" {...(selecting ? {} : sortable.itemProps(p.id))}>
                    {before && <div className="absolute -left-3.5 top-0 bottom-8 w-1 rounded bg-blue-500" />}
                    {after && <div className="absolute -right-3.5 top-0 bottom-8 w-1 rounded bg-blue-500" />}
                    <Link
                      href={`/editor?id=${p.id}`}
                      draggable={false}
                      onClick={(e) => {
                        if (!selecting) return;
                        e.preventDefault();
                        togglePick(p.id);
                      }}
                      className={`block transition-transform ${selecting ? '' : 'group-hover:-translate-y-1'} active:scale-95 ${sortable.dragId === p.id ? 'opacity-30' : ''}`}
                    >
                      <PageThumb page={p} className={`rounded-lg shadow-md ring-1 ring-black/10 ${isPicked ? 'outline-4 outline-blue-500' : ''}`} />
                      {selecting && (
                        <span className={`absolute top-2 left-2 h-7 w-7 grid place-items-center rounded-full shadow ${isPicked ? 'bg-blue-600 text-white' : 'bg-white/90 ring-2 ring-slate-300'}`}>
                          {isPicked && <CheckIcon size={16} />}
                        </span>
                      )}
                    </Link>
                    <div className="mt-2 flex items-center justify-center gap-1 text-xs text-slate-500">
                      <span>{i + 1}</span>
                      {!!p.tags?.length && <span className="text-blue-600 dark:text-blue-400 truncate">{p.tags.map((t) => `#${t}`).join(' ')}</span>}
                      {texts?.has(p.id) && <span title="Handwriting is searchable">· Aa</span>}
                    </div>
                    {!selecting && (
                      <button
                        className="absolute top-2 right-2 h-8 w-8 grid place-items-center rounded-full bg-white/90 dark:bg-slate-700/90 shadow ring-1 ring-black/10 opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100"
                        title="Page options"
                        onClick={() => setPageMenu(pageMenu === p.id ? null : p.id)}
                      >
                        <MoreIcon size={16} />
                      </button>
                    )}
                    {pageMenu === p.id && (
                      <>
                        <div className="fixed inset-0 z-20" onClick={() => setPageMenu(null)} />
                        <div
                          className="absolute right-0 top-11 z-30 w-60 rounded-2xl bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10 p-2 text-sm"
                          onClick={() => setPageMenu(null)}
                        >
                          <button className={menuItem} onClick={() => duplicatePage(p.id)}>
                            <CopyIcon size={18} /> Duplicate page
                          </button>
                          {!p.section && (
                            <button className={menuItem} onClick={() => setDialog({ kind: 'section', page: p })}>
                              <SectionIcon size={18} /> Start new section here…
                            </button>
                          )}
                          {sectioned && (
                            <button className={menuItem} onClick={() => setDialog({ kind: 'pickSection', ids: [p.id] })}>
                              <SectionIcon size={18} /> Move to section…
                            </button>
                          )}
                          <button className={menuItem} onClick={() => setDialog({ kind: 'movePages', ids: [p.id] })}>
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
              {si === sections.length - 1 && !selecting && (
                <button
                  className="aspect-[3/4] rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-600 grid place-items-center text-slate-400 hover:text-blue-500 hover:border-blue-400 transition"
                  onClick={async () => router.push(`/editor?id=${await addPage(notebookId, template)}`)}
                  title="Add page"
                >
                  <span className="flex flex-col items-center gap-1 text-sm">
                    <PlusIcon size={28} /> Add page
                  </span>
                </button>
              )}
            </div>
          </section>
        );
      })}
      {!!pages && !pages.length && (
        <button
          className="w-44 aspect-[3/4] rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-600 grid place-items-center text-slate-400 hover:text-blue-500 hover:border-blue-400 transition"
          onClick={async () => router.push(`/editor?id=${await addPage(notebookId, template)}`)}
        >
          <span className="flex flex-col items-center gap-1 text-sm">
            <PlusIcon size={28} /> Add page
          </span>
        </button>
      )}
      {!!pages && pages.length > 1 && !selecting && (
        <p className="text-xs text-slate-400 mt-6 text-center">Hold a page to drag it to a new position{sectioned ? ' or into another section' : ''}.</p>
      )}

      {selecting && (
        <div className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 flex flex-wrap items-center justify-center gap-1 rounded-2xl bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10 px-3 py-2 text-sm">
          <span className="px-2 font-semibold tabular-nums">{picked.size} selected</span>
          <button className={bulkBtn} onClick={() => setPicked(picked.size === ids.length ? new Set() : new Set(ids))}>
            {picked.size === ids.length && ids.length ? 'Select none' : 'Select all'}
          </button>
          <span className="h-6 w-px bg-black/10 dark:bg-white/10 mx-1" />
          {sectioned && (
            <button className={bulkBtn} disabled={!picked.size} onClick={() => setDialog({ kind: 'pickSection', ids: ordered() })}>
              <SectionIcon size={16} /> Section
            </button>
          )}
          <button className={bulkBtn} disabled={!picked.size} onClick={() => setDialog({ kind: 'movePages', ids: ordered() })}>
            <BookIcon size={16} /> Move
          </button>
          <button className={bulkBtn} disabled={!picked.size} onClick={() => setDialog({ kind: 'bulkTags', ids: ordered() })}>
            <TagIcon size={16} /> Tag
          </button>
          <button
            className={bulkBtn}
            disabled={!picked.size}
            onClick={async () => {
              for (const id of ordered().reverse()) await duplicatePage(id);
              stopSelecting();
            }}
          >
            <CopyIcon size={16} /> Duplicate
          </button>
          <button
            className={`${bulkBtn} text-red-600`}
            disabled={!picked.size}
            onClick={() => {
              trashPages(ordered());
              stopSelecting();
            }}
          >
            <TrashIcon size={16} /> Trash
          </button>
          <button className="ml-1 rounded-lg bg-blue-600 text-white font-semibold px-3 py-1.5" onClick={stopSelecting}>
            Done
          </button>
        </div>
      )}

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
        <Dialog title="Move to subject" onClose={() => setDialog(null)}>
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
      {dialog?.kind === 'movePages' && (
        <Dialog title={dialog.ids.length === 1 ? 'Move page to…' : `Move ${dialog.ids.length} pages to…`} onClose={() => setDialog(null)}>
          <div className="max-h-72 overflow-y-auto -mx-2">
            {notebooks
              .filter((n) => n.id !== notebookId)
              .sort((a, b) => a.title.localeCompare(b.title))
              .map((n) => (
                <button
                  key={n.id}
                  className={menuItem}
                  onClick={() => {
                    movePages(dialog.ids, n.id);
                    setDialog(null);
                    stopSelecting();
                  }}
                >
                  <span className="h-4 w-3 rounded-sm" style={{ background: n.color }} /> {n.title}
                </button>
              ))}
            {notebooks.length < 2 && <p className="px-2 text-slate-500">Create another notebook first.</p>}
          </div>
        </Dialog>
      )}
      {dialog?.kind === 'pickSection' && (
        <Dialog title={dialog.ids.length === 1 ? 'Move page to section' : `Move ${dialog.ids.length} pages to section`} onClose={() => setDialog(null)}>
          <div className="max-h-72 overflow-y-auto -mx-2">
            {sections.map((sec) => (
              <button
                key={sec.startId ?? 'lead'}
                className={menuItem}
                onClick={() => {
                  movePagesToSection(notebookId, dialog.ids, sec.startId);
                  setDialog(null);
                  stopSelecting();
                }}
              >
                <span className="h-3 w-3 rounded" style={{ background: sec.color || '#cbd5e1' }} /> {sec.name || 'Before the first section'}
              </button>
            ))}
            {!sections[0]?.startId ? null : (
              <button
                className={menuItem}
                onClick={() => {
                  movePagesToSection(notebookId, dialog.ids, undefined);
                  setDialog(null);
                  stopSelecting();
                }}
              >
                <span className="h-3 w-3 rounded bg-slate-300" /> Before the first section
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-3">A section’s first page stays where it is, since it holds the section.</p>
        </Dialog>
      )}
      {dialog?.kind === 'bulkTags' && (
        <Dialog title={`Add tags to ${dialog.ids.length} page${dialog.ids.length === 1 ? '' : 's'}`} onClose={() => setDialog(null)}>
          <TagEditor
            tags={[]}
            all={allTags}
            onSave={(t) => {
              addPageTags(dialog.ids, t);
              setDialog(null);
              stopSelecting();
            }}
          />
        </Dialog>
      )}
      {dialog?.kind === 'section' && (
        <SectionDialog
          title={dialog.rename ? 'Rename section' : dialog.page ? 'Start a section at this page' : 'New section'}
          initial={dialog.rename ? (dialog.page?.section?.name ?? '') : ''}
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            if (dialog.rename && dialog.page) await updateSection(dialog.page.id, { name });
            else if (dialog.page) await startSection(dialog.page.id, name);
            else await addSection(notebookId, name, template);
          }}
        />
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
