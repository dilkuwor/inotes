'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Folder, type Notebook, type Page } from '@/lib/db';
import {
  createFolder,
  createNotebook,
  deleteFolder,
  duplicateNotebook,
  isInside,
  moveNotebook,
  normalizeTag,
  renameFolder,
  reorderNotebooks,
  setNotebookTags,
  trashNotebook,
} from '@/lib/repo';
import { exportBackup, importBackup } from '@/lib/files';
import { setSettings, useSettings } from '@/lib/settings';
import { useSync } from '@/lib/sync';
import PageThumb from './PageThumb';
import { AccountButton, SafetyBanners, SignInResult, StoragePersistence } from './Account';
import { moveTo, useSortable } from './useSortable';
import Trash from './Trash';
import {
  BackIcon,
  BookIcon,
  CloseIcon,
  CopyIcon,
  FolderIcon,
  MoreIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  StarIcon,
  TagIcon,
  TrashIcon,
} from './icons';

type Sort = 'recent' | 'name' | 'manual';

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
      {nb.kind === 'canvas' && (
        <span className="absolute bottom-2 right-2 rounded-md bg-black/60 text-white text-[10px] font-semibold px-1.5 py-0.5">CANVAS</span>
      )}
    </div>
  );
}

export const menuItem = 'flex w-full items-center gap-3 px-2 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left';
const card = 'rounded-2xl bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10';

/** Centered dialog used by the library's small forms. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={onClose}>
      <div className={`${card} w-full max-w-sm p-5 text-sm`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-base">{title}</h2>
          <button className="h-8 w-8 grid place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function folderPath(folders: Folder[], id?: string) {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: Folder[] = [];
  for (let f = id ? byId.get(id) : undefined, guard = 0; f && guard < 50; f = f.parentId ? byId.get(f.parentId) : undefined, guard++) out.unshift(f);
  return out;
}

export function FolderPicker({
  folders,
  value,
  exclude,
  onPick,
}: {
  folders: Folder[];
  value?: string;
  exclude?: string;
  onPick: (id?: string) => void;
}) {
  const rows: { f?: Folder; depth: number }[] = [{ depth: 0 }];
  const walk = (parent: string | undefined, depth: number) => {
    for (const f of folders.filter((x) => x.parentId === parent).sort((a, b) => a.name.localeCompare(b.name))) {
      if (exclude && isInside(folders, f.id, exclude)) continue;
      rows.push({ f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(undefined, 1);
  return (
    <div className="max-h-72 overflow-y-auto -mx-2">
      {rows.map(({ f, depth }) => (
        <button
          key={f?.id ?? 'root'}
          className={`${menuItem} ${value === f?.id ? 'text-blue-600 font-semibold' : ''}`}
          style={{ paddingLeft: 8 + depth * 16 }}
          onClick={() => onPick(f?.id)}
        >
          {f ? <FolderIcon size={18} /> : <BookIcon size={18} />} {f ? f.name : 'Library (top level)'}
        </button>
      ))}
    </div>
  );
}

function TagEditor({ tags, all, onSave }: { tags: string[]; all: string[]; onSave: (tags: string[]) => void }) {
  const [list, setList] = useState(tags);
  const [text, setText] = useState('');
  const add = (t: string) => {
    const n = normalizeTag(t);
    if (n && !list.includes(n)) setList([...list, n]);
    setText('');
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3 min-h-8">
        {list.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 px-2.5 py-1">
            #{t}
            <button onClick={() => setList(list.filter((x) => x !== t))} title="Remove">
              <CloseIcon size={12} />
            </button>
          </span>
        ))}
        {!list.length && <span className="text-slate-500">No tags yet.</span>}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add(text);
        }}
      >
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a tag"
          list="all-tags"
          className="flex-1 rounded-lg ring-1 ring-black/10 dark:ring-white/20 bg-transparent px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500"
        />
        <datalist id="all-tags">
          {all.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <button className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 px-3">Add</button>
      </form>
      <div className="flex justify-end mt-4">
        <button
          className="rounded-lg bg-blue-600 text-white font-semibold px-4 py-2"
          onClick={() => onSave(text.trim() ? [...list, normalizeTag(text)] : list)}
        >
          Save
        </button>
      </div>
    </div>
  );
}

function NameDialog({ title, initial, onSave, onClose }: { title: string; initial: string; onSave: (v: string) => void; onClose: () => void }) {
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
          onChange={(e) => setV(e.target.value)}
          onFocus={(e) => e.target.select()}
          className="w-full rounded-lg ring-1 ring-black/10 dark:ring-white/20 bg-transparent px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="flex justify-end mt-4">
          <button className="rounded-lg bg-blue-600 text-white font-semibold px-4 py-2">Save</button>
        </div>
      </form>
    </Dialog>
  );
}

type DialogState =
  | null
  | { kind: 'move'; nb: Notebook }
  | { kind: 'tags'; nb: Notebook }
  | { kind: 'newFolder' }
  | { kind: 'renameFolder'; folder: Folder }
  | { kind: 'moveFolder'; folder: Folder };

export default function Library() {
  const router = useRouter();
  const params = useSearchParams();
  const folderId = params.get('folder') ?? undefined;
  const tag = params.get('tag') ?? undefined;
  const view = params.get('view');
  const settings = useSettings();
  const sync = useSync();
  const [q, setQ] = useState('');
  const [sort, setSortState] = useState<Sort>('recent');
  useEffect(() => {
    const saved = localStorage.getItem('inotes.sort') as Sort | null;
    if (saved) setSortState(saved);
  }, []);
  const setSort = (s: Sort) => {
    setSortState(s);
    localStorage.setItem('inotes.sort', s);
  };
  const [showSettings, setShowSettings] = useState(false);
  const [newMenu, setNewMenu] = useState(false);
  const [cardMenu, setCardMenu] = useState<string | null>(null);
  const [folderMenu, setFolderMenu] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busy, setBusy] = useState('');
  const restoreRef = useRef<HTMLInputElement>(null);

  const all = useLiveQuery(() => db.notebooks.toArray(), []);
  const folders = useLiveQuery(() => db.folders.toArray(), []) ?? [];
  const trashCount = useLiveQuery(async () => (await db.notebooks.filter((n) => !!n.deletedAt).count()) + (await db.pages.filter((p) => !!p.deletedAt).count()), []);
  const pageInfo = useLiveQuery(async () => {
    const counts = new Map<string, number>();
    const first = new Map<string, Page>();
    await db.pages.each((p) => {
      if (p.deletedAt) return;
      counts.set(p.notebookId, (counts.get(p.notebookId) ?? 0) + 1);
      const f = first.get(p.notebookId);
      if (!f || p.order < f.order) first.set(p.notebookId, p);
    });
    return { counts, first };
  }, []);
  const needle = q.trim().toLowerCase();
  const textHits = useLiveQuery(async () => {
    if (!needle) return [];
    const hits: { id: string; pageId: string; notebook: string; text: string; kind: 'typed' | 'handwriting' }[] = [];
    const pageNb = async (pageId: string) => {
      const page = await db.pages.get(pageId);
      if (!page || page.deletedAt) return null;
      const nb = await db.notebooks.get(page.notebookId);
      return nb && !nb.deletedAt ? { page, nb } : null;
    };
    const snippet = (t: string) => {
      const i = t.toLowerCase().indexOf(needle);
      return (i > 40 ? '…' : '') + t.slice(Math.max(0, i - 40), i + 80).replace(/\s+/g, ' ');
    };
    for (const it of await db.items.filter((i) => i.type === 'text' && i.data.toLowerCase().includes(needle)).toArray()) {
      const r = await pageNb(it.pageId);
      if (r) hits.push({ id: it.id, pageId: r.page.id, notebook: r.nb.title, text: snippet(it.data), kind: 'typed' });
    }
    for (const pt of await db.pageText.filter((p) => p.text.toLowerCase().includes(needle)).toArray()) {
      const r = await pageNb(pt.pageId);
      if (r) hits.push({ id: `hw-${pt.pageId}`, pageId: r.page.id, notebook: r.nb.title, text: snippet(pt.text), kind: 'handwriting' });
    }
    for (const p of await db.pages.filter((p) => !p.deletedAt && !!p.tags?.some((t) => t.includes(needle.replace(/^#/, '')))).toArray()) {
      const r = await pageNb(p.id);
      if (r) hits.push({ id: `tag-${p.id}`, pageId: p.id, notebook: r.nb.title, text: p.tags!.map((t) => `#${t}`).join(' '), kind: 'typed' });
    }
    return hits;
  }, [needle]);

  const live = (all ?? []).filter((n) => !n.deletedAt);
  const allTags = useMemo(() => [...new Set(live.flatMap((n) => n.tags ?? []))].sort(), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const currentFolder = folders.find((f) => f.id === folderId);
  const path = folderPath(folders, folderId);
  const subfolders = needle || tag ? [] : folders.filter((f) => f.parentId === folderId).sort((a, b) => a.name.localeCompare(b.name));

  // Searching and tag filters look across all folders; otherwise show the current folder only.
  let shown = live.filter((n) => {
    if (needle) return n.title.toLowerCase().includes(needle) || !!n.tags?.some((t) => t.includes(needle.replace(/^#/, '')));
    if (tag) return !!n.tags?.includes(tag);
    return n.folderId === folderId || (!!n.folderId && !folders.some((f) => f.id === n.folderId) && !folderId);
  });
  if (sort === 'name') shown = [...shown].sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'manual') shown = [...shown].sort((a, b) => (a.order ?? -a.createdAt) - (b.order ?? -b.createdAt));
  else shown = [...shown].sort((a, b) => b.updatedAt - a.updatedAt);
  const favorites = !folderId && !tag && !needle ? live.filter((n) => n.favorite).sort((a, b) => b.updatedAt - a.updatedAt) : [];
  const ids = shown.map((n) => n.id);

  const sortable = useSortable(ids, {
    enabled: !needle,
    onDrop: (id, t) => {
      if (t.dropId) {
        moveNotebook(id, t.dropId === 'root' ? undefined : t.dropId);
        return;
      }
      if (sort !== 'manual') setSort('manual');
      reorderNotebooks(moveTo(ids, id, t.index));
    },
  });

  const go = (q: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v) sp.set(k, v);
    router.push(sp.size ? `/?${sp}` : '/');
  };

  const newNotebook = async (kind: Notebook['kind'] = 'pages') => {
    const { pageId } = await createNotebook(kind === 'canvas' ? 'Untitled canvas' : 'Untitled notebook', kind === 'canvas' ? 'blank' : 'lined', { folderId, kind });
    router.push(`/editor?id=${pageId}`);
  };

  if (view === 'trash') return <Trash />;

  const grid = (list: Notebook[], sortableGrid: boolean) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-8">
      {list.map((nb, i) => {
        const dragging = sortableGrid && sortable.dragId === nb.id;
        const before = sortableGrid && sortable.dragId && sortable.overIndex === i;
        const after = sortableGrid && sortable.dragId && sortable.overIndex === list.length && i === list.length - 1;
        return (
          <div key={nb.id} className="relative group" {...(sortableGrid ? sortable.itemProps(nb.id) : {})}>
            {before && <div className="absolute -left-3.5 top-0 bottom-10 w-1 rounded bg-blue-500" />}
            {after && <div className="absolute -right-3.5 top-0 bottom-10 w-1 rounded bg-blue-500" />}
            <Link href={`/notebook?id=${nb.id}`} className={`block ${dragging ? 'opacity-30' : ''}`} draggable={false}>
              <div className="relative transition-transform group-hover:-translate-y-1 group-active:scale-95">
                <NotebookCover nb={nb} firstPage={pageInfo?.first.get(nb.id)} />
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
            </Link>
            <div className="mt-3 px-0.5 flex gap-1">
              <Link href={`/notebook?id=${nb.id}`} className="flex-1 min-w-0" draggable={false}>
                <div className="font-semibold text-sm leading-snug line-clamp-2">{nb.title}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {pageInfo?.counts.get(nb.id) ?? 0} page{pageInfo?.counts.get(nb.id) === 1 ? '' : 's'} · {timeAgo(nb.updatedAt)}
                </div>
                {!!nb.tags?.length && <div className="text-xs text-blue-600 dark:text-blue-400 truncate mt-0.5">{nb.tags.map((t) => `#${t}`).join(' ')}</div>}
              </Link>
              <div className="relative">
                <button
                  className="h-7 w-7 grid place-items-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10"
                  title="More"
                  onClick={() => setCardMenu(cardMenu === nb.id ? null : nb.id)}
                >
                  <MoreIcon size={16} />
                </button>
                {cardMenu === nb.id && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setCardMenu(null)} />
                    <div className={`${card} absolute right-0 top-8 z-30 w-56 p-2 text-sm`} onClick={() => setCardMenu(null)}>
                      <button className={menuItem} onClick={() => db.notebooks.update(nb.id, { favorite: !nb.favorite })}>
                        <StarIcon size={18} /> {nb.favorite ? 'Remove from favorites' : 'Add to favorites'}
                      </button>
                      <button className={menuItem} onClick={() => setDialog({ kind: 'move', nb })}>
                        <FolderIcon size={18} /> Move to folder…
                      </button>
                      <button className={menuItem} onClick={() => setDialog({ kind: 'tags', nb })}>
                        <TagIcon size={18} /> Tags…
                      </button>
                      <button className={menuItem} onClick={() => duplicateNotebook(nb.id)}>
                        <CopyIcon size={18} /> Duplicate
                      </button>
                      <hr className="border-black/5 dark:border-white/10 my-1" />
                      <button className={`${menuItem} text-red-600`} onClick={() => trashNotebook(nb.id)}>
                        <TrashIcon size={18} /> Move to Trash
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  const sectionTitle = 'text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4';
  const headerBtn = 'h-10 rounded-xl ring-1 ring-black/10 dark:ring-white/10 bg-white dark:bg-slate-800';
  const dragged = sortable.dragId ? live.find((n) => n.id === sortable.dragId) : undefined;

  return (
    <main className="min-h-full max-w-6xl mx-auto px-6 pb-20 pt-[max(2rem,env(safe-area-inset-top))]">
      <SignInResult />
      <header className="flex flex-wrap items-center gap-3 mb-6">
        <div className="mr-auto min-w-0">
          {(folderId || tag) && (
            <nav className="flex flex-wrap items-center gap-1 text-sm text-blue-600 dark:text-blue-400 mb-1 -ml-1">
              <button
                className={`inline-flex items-center gap-0.5 rounded-md px-1 ${sortable.overDrop === 'root' ? 'bg-blue-500/20' : ''}`}
                data-drop-id={folderId ? 'root' : undefined}
                onClick={() => go({})}
              >
                <BackIcon size={16} /> Notebooks
              </button>
              {path.slice(0, -1).map((f) => (
                <button key={f.id} className={`rounded-md px-1 ${sortable.overDrop === f.id ? 'bg-blue-500/20' : ''}`} data-drop-id={f.id} onClick={() => go({ folder: f.id })}>
                  / {f.name}
                </button>
              ))}
            </nav>
          )}
          <h1 className="text-3xl font-bold tracking-tight truncate">{tag ? `#${tag}` : (currentFolder?.name ?? 'Notebooks')}</h1>
          {all && (
            <p className="text-sm text-slate-500 mt-0.5">
              {shown.length} notebook{shown.length === 1 ? '' : 's'}
              {!!subfolders.length && ` · ${subfolders.length} folder${subfolders.length === 1 ? '' : 's'}`}
            </p>
          )}
        </div>
        <label className="relative flex items-center">
          <SearchIcon size={16} className="absolute left-3 text-slate-400 pointer-events-none" />
          <input
            type="search"
            placeholder="Search notes"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-56 h-10 rounded-xl bg-white dark:bg-slate-800 ring-1 ring-black/10 dark:ring-white/10 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
          />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={`${headerBtn} px-3 text-sm`} title="Sort">
          <option value="recent">Recent</option>
          <option value="name">Name</option>
          <option value="manual">My order</option>
        </select>
        <button className={`${headerBtn} w-10 grid place-items-center ${showSettings ? 'text-blue-600' : ''}`} onClick={() => setShowSettings((s) => !s)} title="Settings">
          <SettingsIcon size={18} />
        </button>
        <AccountButton />
        <div className="relative">
          <button
            className="h-10 pl-3 pr-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-1.5 shadow-sm active:scale-95"
            onClick={() => setNewMenu((m) => !m)}
          >
            <PlusIcon size={18} /> New
          </button>
          {newMenu && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setNewMenu(false)} />
              <div className={`${card} absolute right-0 top-12 z-30 w-60 p-2 text-sm`} onClick={() => setNewMenu(false)}>
                <button className={menuItem} onClick={() => newNotebook('pages')}>
                  <BookIcon size={18} />
                  <span>
                    Notebook<span className="block text-xs text-slate-500">Pages you flip through</span>
                  </span>
                </button>
                <button className={menuItem} onClick={() => newNotebook('canvas')}>
                  <PlusIcon size={18} />
                  <span>
                    Canvas<span className="block text-xs text-slate-500">One page that grows as you write</span>
                  </span>
                </button>
                <button className={menuItem} onClick={() => setDialog({ kind: 'newFolder' })}>
                  <FolderIcon size={18} /> Folder
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <SafetyBanners hasNotes={live.length > 0} />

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
            <label className="flex items-center justify-between gap-4 py-3">
              <span>
                Shape recognition
                <span className="block text-xs text-slate-500">Hold the pen still at the end of a stroke to snap it to a line, circle, rectangle or arrow</span>
              </span>
              <input type="checkbox" checked={settings.shapeSnap} onChange={(e) => setSettings({ shapeSnap: e.target.checked })} />
            </label>
            {sync.ai && (
              <label className="flex items-center justify-between gap-4 py-3">
                <span>
                  AI features
                  <span className="block text-xs text-slate-500">
                    Pages you convert, summarize or quiz on are sent to Anthropic’s Claude to be read. Nothing is sent unless you ask.
                  </span>
                </span>
                <input type="checkbox" checked={settings.aiConsent} onChange={(e) => setSettings({ aiConsent: e.target.checked })} />
              </label>
            )}
            <StoragePersistence />
            <div className="flex flex-wrap items-center gap-2 py-3">
              <span className="mr-auto">
                Backup
                <span className="block text-xs text-slate-500">
                  {sync.user ? 'Your notes sync to your account. ' : 'Notes are stored only on this device. '}
                  Last backup: {settings.lastBackupAt ? new Date(settings.lastBackupAt).toLocaleDateString() : 'never'}.
                </span>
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

      {!folderId && !needle && (allTags.length > 0 || !!trashCount) && (
        <div className="flex flex-wrap items-center gap-2 mb-8 text-sm">
          {allTags.map((t) => (
            <button
              key={t}
              className={`rounded-full px-3 py-1 ring-1 ${tag === t ? 'bg-blue-600 text-white ring-blue-600' : 'ring-black/10 dark:ring-white/15 bg-white dark:bg-slate-800'}`}
              onClick={() => go(tag === t ? {} : { tag: t })}
            >
              #{t}
            </button>
          ))}
          {!!trashCount && (
            <Link href="/?view=trash" className="ml-auto inline-flex items-center gap-1.5 text-slate-500 hover:text-red-600">
              <TrashIcon size={16} /> Trash ({trashCount})
            </Link>
          )}
        </div>
      )}

      {all && live.length === 0 && !folderId && !folders.length && (
        <div className="flex flex-col items-center text-center py-24">
          <div className="h-20 w-20 rounded-3xl bg-blue-600/10 text-blue-600 grid place-items-center mb-6">
            <BookIcon size={40} />
          </div>
          <h2 className="text-xl font-semibold mb-2">Your first notebook is one tap away</h2>
          <p className="text-slate-500 max-w-sm mb-6">Write naturally with Apple Pencil, rest your palm on the screen, and scroll with your finger.</p>
          <button className="h-11 px-5 rounded-xl bg-blue-600 text-white font-semibold flex items-center gap-2 active:scale-95" onClick={() => newNotebook()}>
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
                <Link href={`/editor?id=${h.pageId}`} className="block rounded-xl bg-white dark:bg-slate-800 px-4 py-3 ring-1 ring-black/5 dark:ring-white/10 hover:ring-blue-500">
                  <span className="text-xs text-slate-500">
                    {h.notebook}
                    {h.kind === 'handwriting' && ' · handwriting'}
                  </span>
                  <div className="truncate text-sm">{h.text}</div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {needle && all && !shown.length && !textHits?.length && <p className="text-center text-slate-500 py-16">Nothing matches “{q}”.</p>}

      {subfolders.length > 0 && (
        <section className="mb-12">
          <h2 className={sectionTitle}>Folders</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
            {subfolders.map((f) => {
              const count = live.filter((n) => n.folderId === f.id).length;
              return (
                <div
                  key={f.id}
                  data-drop-id={f.id}
                  className={`relative flex items-center gap-3 rounded-2xl px-4 py-3 ring-1 transition ${
                    sortable.overDrop === f.id ? 'ring-2 ring-blue-500 bg-blue-500/10' : 'ring-black/5 dark:ring-white/10 bg-white dark:bg-slate-800'
                  }`}
                >
                  <button className="flex flex-1 min-w-0 items-center gap-3 text-left" onClick={() => go({ folder: f.id })}>
                    <FolderIcon size={28} className="text-blue-500 shrink-0" />
                    <span className="min-w-0">
                      <span className="block font-semibold text-sm truncate">{f.name}</span>
                      <span className="block text-xs text-slate-500">
                        {count} notebook{count === 1 ? '' : 's'}
                      </span>
                    </span>
                  </button>
                  <button className="h-7 w-7 grid place-items-center rounded-lg text-slate-500 hover:bg-black/5" onClick={() => setFolderMenu(folderMenu === f.id ? null : f.id)}>
                    <MoreIcon size={16} />
                  </button>
                  {folderMenu === f.id && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => setFolderMenu(null)} />
                      <div className={`${card} absolute right-0 top-12 z-30 w-52 p-2 text-sm`} onClick={() => setFolderMenu(null)}>
                        <button className={menuItem} onClick={() => setDialog({ kind: 'renameFolder', folder: f })}>
                          Rename…
                        </button>
                        <button className={menuItem} onClick={() => setDialog({ kind: 'moveFolder', folder: f })}>
                          Move to…
                        </button>
                        <button className={`${menuItem} text-red-600`} onClick={() => deleteFolder(f.id)}>
                          Delete folder (keeps notebooks)
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {favorites.length > 0 && (
        <section className="mb-12">
          <h2 className={sectionTitle}>Favorites</h2>
          {grid(favorites, false)}
        </section>
      )}

      {shown.length > 0 && (
        <section>
          <h2 className={sectionTitle}>
            {needle ? 'Notebooks' : sort === 'recent' ? 'Recent' : sort === 'name' ? 'All notebooks' : 'My order'}
            {!needle && <span className="normal-case tracking-normal font-normal ml-2 text-slate-400">· hold a notebook to drag it into a folder or new spot</span>}
          </h2>
          {grid(shown, true)}
        </section>
      )}

      {all && folderId && !shown.length && !subfolders.length && (
        <div className="text-center text-slate-500 py-16">
          This folder is empty.{' '}
          <button className="text-blue-600" onClick={() => newNotebook()}>
            Create a notebook here
          </button>
        </div>
      )}

      {dragged && sortable.pos && (
        <div className="fixed z-50 pointer-events-none w-28 -translate-x-1/2 -translate-y-1/2 rotate-3 opacity-90" style={{ left: sortable.pos.x, top: sortable.pos.y }}>
          <NotebookCover nb={dragged} firstPage={pageInfo?.first.get(dragged.id)} className="shadow-2xl" />
        </div>
      )}

      {dialog?.kind === 'move' && (
        <Dialog title={`Move “${dialog.nb.title}”`} onClose={() => setDialog(null)}>
          <FolderPicker
            folders={folders}
            value={dialog.nb.folderId}
            onPick={(id) => {
              moveNotebook(dialog.nb.id, id);
              setDialog(null);
            }}
          />
        </Dialog>
      )}
      {dialog?.kind === 'moveFolder' && (
        <Dialog title={`Move folder “${dialog.folder.name}”`} onClose={() => setDialog(null)}>
          <FolderPicker
            folders={folders}
            value={dialog.folder.parentId}
            exclude={dialog.folder.id}
            onPick={(id) => {
              db.folders.where('id').equals(dialog.folder.id).modify((f) => {
                if (id) f.parentId = id;
                else delete f.parentId;
                f.updatedAt = Date.now();
              });
              setDialog(null);
            }}
          />
        </Dialog>
      )}
      {dialog?.kind === 'tags' && (
        <Dialog title={`Tags for “${dialog.nb.title}”`} onClose={() => setDialog(null)}>
          <TagEditor
            tags={dialog.nb.tags ?? []}
            all={allTags}
            onSave={(t) => {
              setNotebookTags(dialog.nb.id, t);
              setDialog(null);
            }}
          />
        </Dialog>
      )}
      {dialog?.kind === 'newFolder' && (
        <NameDialog title={currentFolder ? `New folder in “${currentFolder.name}”` : 'New folder'} initial="New folder" onSave={(n) => createFolder(n, folderId)} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'renameFolder' && (
        <NameDialog title="Rename folder" initial={dialog.folder.name} onSave={(n) => renameFolder(dialog.folder.id, n)} onClose={() => setDialog(null)} />
      )}
    </main>
  );
}

export { TagEditor };
