'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Folder, type Notebook, type Page, type Template } from '@/lib/db';
import {
  addNotebookTags,
  createFolder,
  createNotebook,
  deleteFolder,
  duplicateNotebook,
  isInside,
  moveNotebook,
  moveNotebooks,
  normalizeTag,
  renameFolder,
  reorderNotebooks,
  setFavorite,
  setNotebookTags,
  trashNotebook,
  trashNotebooks,
} from '@/lib/repo';
import { groupNotebooks, rootFolder, type GroupBy } from '@/lib/grouping';
import { GLYPHS, glyphFromName, notebookGlyph } from '@/lib/glyphs';
import { useAccent } from '@/lib/accent';
import LibrarySidebar, { RECENT_DAYS } from './LibrarySidebar';
import { exportBackup, importAsNotebook, importBackup } from '@/lib/files';
import { DESIGNS, setSettings, useSettings } from '@/lib/settings';
import { useSync } from '@/lib/sync';
import PageThumb from './PageThumb';
import { SafetyBanners, SignInResult, StoragePersistence } from './Account';
import { moveTo, useSortable } from './useSortable';
import Trash from './Trash';
import {
  BackIcon,
  BookIcon,
  CanvasIcon,
  CalendarIcon,
  CaretDownIcon,
  CheckIcon,
  GLYPH_ICONS,
  SortIcon,
  FileIcon,
  FileImportIcon,
  FilterIcon,
  GridIcon,
  HandwriteIcon,
  ListIcon,
  PencilIcon,
  ScanIcon,
  UploadIcon,
  ImageIcon,
  ChevronIcon,
  CloseIcon,
  CopyIcon,
  FolderIcon,
  MoreIcon,
  PlusIcon,
  SearchIcon,
  MenuIcon,
  StarIcon,
  TagIcon,
  TrashIcon,
} from './icons';

type Sort = 'recent' | 'name' | 'manual';
type Layout = 'grid' | 'list';

const SORTS: [Sort, string, string][] = [
  ['recent', 'Last edited', 'Recent'],
  ['name', 'Name', 'Name'],
  ['manual', 'My order', 'My order'],
];
const GROUPS: [GroupBy, string][] = [
  ['none', 'Nothing'],
  ['subject', 'Subject'],
  ['tag', 'Tag'],
  ['date', 'Date'],
];
const TEMPLATES: [Template, string][] = [
  ['lined', 'Lined'],
  ['grid', 'Grid'],
  ['dotted', 'Dotted'],
  ['cornell', 'Cornell notes'],
  ['daily', 'Daily planner'],
  ['weekly', 'Weekly planner'],
  ['music', 'Music staff'],
  ['blank', 'Blank'],
];

function timeAgo(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Switches the app's look (Classic / Paper / Minimal / Vivid). */
function DesignPicker() {
  const { design } = useSettings();
  return (
    <div className="inline-flex rounded-xl p-1 text-xs font-medium bg-black/5 dark:bg-white/10">
      {DESIGNS.map((d) => (
        <button
          key={d.id}
          title={d.hint}
          className={`rounded-lg px-2.5 py-1.5 ${design === d.id ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'}`}
          onClick={() => setSettings({ design: d.id })}
        >
          {d.label}
        </button>
      ))}
    </div>
  );
}

export function NotebookCover({ nb, firstPage, className = '' }: { nb: Notebook; firstPage?: Page; className?: string }) {
  return (
    <div className={`nb-cover relative aspect-[3/4] rounded-r-xl rounded-l-md overflow-hidden shadow-md ring-1 ring-black/10 bg-white ${className}`}>
      {firstPage && <PageThumb page={firstPage} scale={0.25} className="absolute inset-0 w-full h-full" />}
      <div className="nb-spine absolute left-0 top-0 bottom-0 w-3" style={{ backgroundColor: nb.color }} />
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
          {f ? <span className="h-3 w-3 rounded-full shrink-0" style={{ background: f.color ?? '#94a3b8' }} /> : <BookIcon size={18} />} {f ? f.name : 'No subject (Unfiled)'}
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

/** Soft painted hills in a notebook's color: the landscape at the bottom of its watercolor wash. */
function Hills({ color, className }: { color: string; className: string }) {
  return (
    <span aria-hidden className={`pointer-events-none ${className}`}>
      <svg viewBox="0 0 200 60" preserveAspectRatio="none" className="block h-full w-full blur-[0.6px]">
        <path d="M0 30 C30 14 62 18 92 28 S150 12 200 24 L200 60 L0 60 Z" fill={color} fillOpacity={0.13} />
        <path d="M0 44 C38 30 78 38 118 44 S178 32 200 38 L200 60 L0 60 Z" fill={color} fillOpacity={0.2} />
      </svg>
    </span>
  );
}

type DialogState =
  | null
  | { kind: 'move'; nb: Notebook }
  | { kind: 'tags'; nb: Notebook }
  | { kind: 'icon'; nb: Notebook }
  | { kind: 'newFolder'; parentId?: string }
  | { kind: 'bulkMove' }
  | { kind: 'bulkTags' }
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
  const [groupPref, setGroupPref] = useState<GroupBy>('none');
  const [layout, setLayoutState] = useState<Layout>('grid');
  useEffect(() => {
    if (localStorage.getItem('inotes.layout') === 'list') setLayoutState('list');
  }, []);
  const setLayout = (l: Layout) => {
    setLayoutState(l);
    localStorage.setItem('inotes.layout', l);
  };
  const [sortMenu, setSortMenu] = useState(false);
  const [groupMenu, setGroupMenu] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [help, setHelp] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  // ⌘K / Ctrl+K jumps to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  useEffect(() => {
    const g = localStorage.getItem('inotes.groupBy') as GroupBy | null;
    if (g) setGroupPref(g);
    try {
      setCollapsed(new Set(JSON.parse(localStorage.getItem('inotes.collapsed') ?? '[]')));
    } catch {}
  }, []);
  const setGroupBy = (g: GroupBy) => {
    setGroupPref(g);
    localStorage.setItem('inotes.groupBy', g);
  };
  const toggleGroup = (key: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      localStorage.setItem('inotes.collapsed', JSON.stringify([...n]));
      return n;
    });
  const [drawer, setDrawer] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const togglePick = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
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
  useAccent(rootFolder(folders, folderId)?.color);
  const path = folderPath(folders, folderId);
  const subfolders = needle || tag || !folderId ? [] : folders.filter((f) => f.parentId === folderId).sort((a, b) => a.name.localeCompare(b.name));

  const known = new Set(folders.map((f) => f.id));
  const recentCut = Date.now() - RECENT_DAYS * 86_400_000;
  const isHome = !folderId && !tag && !view;
  // Searching looks everywhere; otherwise the sidebar place decides.
  let shown = live.filter((n) => {
    if (needle) return n.title.toLowerCase().includes(needle) || !!n.tags?.some((t) => t.includes(needle.replace(/^#/, '')));
    if (tag) return !!n.tags?.includes(tag);
    if (view === 'favorites') return n.favorite;
    if (view === 'recent') return n.updatedAt >= recentCut;
    if (view === 'unfiled') return !n.folderId || !known.has(n.folderId);
    if (folderId) return n.folderId === folderId;
    return true;
  });
  if (view === 'recent') shown = [...shown].sort((a, b) => b.updatedAt - a.updatedAt);
  else if (sort === 'name') shown = [...shown].sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'manual') shown = [...shown].sort((a, b) => (a.order ?? -a.createdAt) - (b.order ?? -b.createdAt));
  else shown = [...shown].sort((a, b) => b.updatedAt - a.updatedAt);
  // Grouping by subject means nothing inside one subject or in Unfiled.
  const groupChoices: GroupBy[] = folderId || view === 'unfiled' ? ['none', 'tag', 'date'] : ['none', 'subject', 'tag', 'date'];
  const groupBy: GroupBy = needle ? 'none' : groupChoices.includes(groupPref) ? groupPref : 'none';
  const groups = groupNotebooks(shown, groupBy, folders);
  const favorites = isHome && !needle && groupBy === 'none' ? live.filter((n) => n.favorite).sort((a, b) => b.updatedAt - a.updatedAt) : [];
  // Views that mix subjects show each notebook's subject under its title.
  const mixed = !folderId && view !== 'unfiled' && groupBy !== 'subject';
  const ids = shown.map((n) => n.id);
  const noteCount = shown.reduce((sum, n) => sum + (pageInfo?.counts.get(n.id) ?? 0), 0);

  const sortable = useSortable(ids, {
    enabled: !needle && !selecting,
    onDrop: (id, t) => {
      if (t.dropId) {
        moveNotebook(id, t.dropId === 'root' ? undefined : t.dropId);
        return;
      }
      if (groupBy !== 'none' || view === 'recent') return;
      if (sort !== 'manual') setSort('manual');
      reorderNotebooks(moveTo(ids, id, t.index));
    },
  });
  const reorderable = groupBy === 'none' && view !== 'recent';

  const go = (q: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v) sp.set(k, v);
    router.push(sp.size ? `/?${sp}` : '/');
  };

  const newNotebook = async (kind: Notebook['kind'] = 'pages', template?: Template) => {
    const { notebookId, pageId } = await createNotebook(kind === 'canvas' ? 'Untitled canvas' : 'Untitled notebook', template ?? (kind === 'canvas' ? 'blank' : 'lined'), { folderId, kind });
    if (view === 'favorites') await db.notebooks.update(notebookId, { favorite: true });
    if (tag) await setNotebookTags(notebookId, [tag]);
    router.push(`/editor?id=${pageId}`);
  };

  const importFiles = async (files: File[], title?: string) => {
    if (!files.length) return;
    setBusy('Importing…');
    try {
      const { pageId } = await importAsNotebook(files, { title, folderId }, setBusy);
      setBusy('');
      router.push(`/editor?id=${pageId}`);
    } catch (err) {
      setBusy(err instanceof Error ? err.message : 'Import failed');
      setTimeout(() => setBusy(''), 4000);
    }
  };

  const dialogs = () => (
    <>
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
      {dialog?.kind === 'icon' && (
        <Dialog title={`Icon for “${dialog.nb.title}”`} onClose={() => setDialog(null)}>
          <div className="grid grid-cols-6 gap-1.5">
            {GLYPHS.map((g) => {
              const Glyph = GLYPH_ICONS[g];
              const on = dialog.nb.icon === g;
              return (
                <button
                  key={g}
                  title={g}
                  className={`aspect-square grid place-items-center rounded-xl ${on ? 'ring-2 ring-blue-500 bg-blue-500/10' : 'hover:bg-black/5 dark:hover:bg-white/10'}`}
                  style={{ color: dialog.nb.color }}
                  onClick={() => {
                    db.notebooks.update(dialog.nb.id, { icon: g });
                    setDialog(null);
                  }}
                >
                  <Glyph size={26} />
                </button>
              );
            })}
          </div>
          <button
            className={`mt-3 w-full rounded-lg px-3 py-2 text-sm ${dialog.nb.icon ? 'hover:bg-black/5 dark:hover:bg-white/10' : 'bg-blue-500/10 text-blue-600 dark:text-blue-400'}`}
            onClick={() => {
              db.notebooks.where('id').equals(dialog.nb.id).modify((n) => {
                delete n.icon;
              });
              setDialog(null);
            }}
          >
            Automatic (from the title or subject)
          </button>
        </Dialog>
      )}
      {dialog?.kind === 'moveFolder' && (
        <Dialog title={`Move subject “${dialog.folder.name}”`} onClose={() => setDialog(null)}>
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
        <NameDialog
          title={dialog.parentId ? `New subject in “${folders.find((f) => f.id === dialog.parentId)?.name ?? ''}”` : 'New subject'}
          initial=""
          onSave={(n) => createFolder(n, dialog.parentId)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'renameFolder' && (
        <NameDialog title="Rename subject" initial={dialog.folder.name} onSave={(n) => renameFolder(dialog.folder.id, n)} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'bulkMove' && (
        <Dialog title={`Move ${picked.size} notebook${picked.size === 1 ? '' : 's'}`} onClose={() => setDialog(null)}>
          <FolderPicker
            folders={folders}
            onPick={(id) => {
              moveNotebooks([...picked], id);
              setDialog(null);
              stopSelecting();
            }}
          />
        </Dialog>
      )}
      {dialog?.kind === 'bulkTags' && (
        <Dialog title={`Add tags to ${picked.size} notebook${picked.size === 1 ? '' : 's'}`} onClose={() => setDialog(null)}>
          <TagEditor
            tags={[]}
            all={allTags}
            onSave={(t) => {
              addNotebookTags([...picked], t);
              setDialog(null);
              stopSelecting();
            }}
          />
        </Dialog>
      )}
    </>
  );

  const sidebar = (
    <LibrarySidebar
      folders={folders}
      notebooks={live}
      tags={allTags}
      trashCount={trashCount ?? 0}
      place={{ folderId, tag, view }}
      overDrop={sortable.overDrop}
      open={drawer}
      pinned={settings.librarySidebar}
      onClose={() => setDrawer(false)}
      onCollapse={() => setSettings({ librarySidebar: !settings.librarySidebar })}
      onSettings={() => setShowSettings((v) => !v)}
      onHelp={() => setHelp(true)}
      settingsOpen={showSettings}
      onGo={(q) => {
        stopSelecting();
        go(q);
      }}
      onNewSubject={(parentId) => setDialog({ kind: 'newFolder', parentId })}
      onRenameSubject={(f) => setDialog({ kind: 'renameFolder', folder: f })}
      onMoveSubject={(f) => setDialog({ kind: 'moveFolder', folder: f })}
    />
  );
  const toggleSidebar = () => {
    if (window.matchMedia('(min-width: 1024px)').matches) setSettings({ librarySidebar: !settings.librarySidebar });
    else setDrawer(true);
  };
  const title = tag ? `#${tag}` : view === 'favorites' ? 'Favorites' : view === 'recent' ? 'Recent' : view === 'unfiled' ? 'Unfiled' : (currentFolder?.name ?? 'All Notebooks');

  if (view === 'trash')
    return (
      <div className="flex min-h-full">
        {sidebar}
        <div className="flex-1 min-w-0">
          <Trash />
        </div>
        {dialogs()}
      </div>
    );

  const openHref = (nb: Notebook) => (nb.kind === 'canvas' && pageInfo?.first.get(nb.id) ? `/editor?id=${pageInfo.first.get(nb.id)!.id}` : `/notebook?id=${nb.id}`);
  const onCardClick = (e: React.MouseEvent, nb: Notebook) => {
    if (!selecting) return;
    e.preventDefault();
    togglePick(nb.id);
  };

  const meta = (nb: Notebook) => {
    const n = pageInfo?.counts.get(nb.id) ?? 0;
    return `${n} page${n === 1 ? '' : 's'} • ${timeAgo(nb.updatedAt)}`;
  };
  /** The notebook's picture: chosen by the user, else canvas / imported PDF, else from its title or subject. */
  const KindIcon = ({ nb, size, painted }: { nb: Notebook; size: number; painted?: boolean }) => {
    if (!nb.icon && nb.kind === 'canvas') return <CanvasIcon size={size} painted={painted} />;
    if (!nb.icon && pageInfo?.first.get(nb.id)?.backgroundId) return <FileImportIcon size={size} painted={painted} />;
    const Glyph = GLYPH_ICONS[notebookGlyph(nb, rootFolder(folders, nb.folderId)?.name)];
    return <Glyph size={size} painted={painted} />;
  };
  const SubjectPill = ({ subject }: { subject: Folder }) => {
    const g = glyphFromName(subject.name);
    const Glyph = g ? GLYPH_ICONS[g] : FolderIcon;
    return (
      <span
        className="subject-pill inline-flex max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-medium"
        style={{ '--c': subject.color ?? '#64748b' } as React.CSSProperties}
      >
        <Glyph size={16} />
        <span className="truncate">{subject.name}</span>
      </span>
    );
  };
  const favButton = (nb: Notebook, className: string) => (
    <button
      className={`grid place-items-center rounded-full ${nb.favorite ? 'text-amber-400' : 'text-slate-400 hover:text-slate-600'} ${className}`}
      title={nb.favorite ? 'Remove from favorites' : 'Add to favorites'}
      onClick={(e) => {
        e.preventDefault();
        db.notebooks.update(nb.id, { favorite: !nb.favorite });
      }}
    >
      <StarIcon size={20} filled={nb.favorite} />
    </button>
  );
  const menuFor = (nb: Notebook, trigger: string, vertical = false) => (
    <div className={`${selecting ? 'invisible' : ''} ${trigger}`}>
      <button
        className="h-8 w-8 grid place-items-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10"
        title="More"
        onClick={() => setCardMenu(cardMenu === nb.id ? null : nb.id)}
      >
        <MoreIcon size={20} className={vertical ? 'rotate-90' : ''} />
      </button>
      {cardMenu === nb.id && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setCardMenu(null)} />
          <div className={`${card} absolute right-0 top-9 z-30 w-56 p-2 text-sm`} onClick={() => setCardMenu(null)}>
            <button className={menuItem} onClick={() => db.notebooks.update(nb.id, { favorite: !nb.favorite })}>
              <StarIcon size={18} /> {nb.favorite ? 'Remove from favorites' : 'Add to favorites'}
            </button>
            <button className={menuItem} onClick={() => setDialog({ kind: 'move', nb })}>
              <FolderIcon size={18} /> Move to subject…
            </button>
            <button className={menuItem} onClick={() => setDialog({ kind: 'tags', nb })}>
              <TagIcon size={18} /> Tags…
            </button>
            <button className={menuItem} onClick={() => setDialog({ kind: 'icon', nb })}>
              <ImageIcon size={18} /> Change icon…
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
  );
  const pickMark = (nb: Notebook, className: string) =>
    selecting && (
      <span
        className={`pointer-events-none absolute z-10 h-7 w-7 grid place-items-center rounded-full shadow ${picked.has(nb.id) ? 'bg-blue-600 text-white' : 'bg-white/90 ring-2 ring-slate-300'} ${className}`}
      >
        {picked.has(nb.id) && <CheckIcon size={16} />}
      </span>
    );
  const surface = 'rounded-2xl bg-white dark:bg-slate-800 shadow-sm ring-1 ring-black/[.06] dark:ring-white/10';

  /** List columns: check, notebook, [subject], pages, last edited, star, menu. Small screens keep check, notebook, star, menu. */
  const colsFor = (withSubject: boolean) =>
    withSubject
      ? 'grid grid-cols-[2.25rem_minmax(0,1fr)_2.5rem_2.5rem] md:grid-cols-[2.25rem_minmax(0,2.4fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1fr)_2.5rem_2.5rem] items-center gap-x-3'
      : 'grid grid-cols-[2.25rem_minmax(0,1fr)_2.5rem_2.5rem] md:grid-cols-[2.25rem_minmax(0,2.6fr)_minmax(0,1fr)_minmax(0,1fr)_2.5rem_2.5rem] items-center gap-x-3';
  const checkBox = (on: boolean, label: string, onClick: (e: React.MouseEvent) => void) => (
    <button role="checkbox" aria-checked={on} aria-label={label} className="h-9 w-9 grid place-items-center" onClick={onClick}>
      <span
        className={`h-[22px] w-[22px] grid place-items-center rounded-md border-2 transition-colors ${
          on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 dark:border-slate-500 bg-white dark:bg-slate-800'
        }`}
      >
        {on && <CheckIcon size={14} />}
      </span>
    </button>
  );
  /** A small spiral notebook with the notebook's picture, for list rows. */
  const MiniCover = ({ nb }: { nb: Notebook }) => (
    <span
      className="nb-wash relative h-12 w-[60px] shrink-0 overflow-hidden rounded-r-md rounded-l-sm shadow-sm ring-1 ring-black/10"
      style={{ '--nb': nb.color } as React.CSSProperties}
    >
      <Hills color={nb.color} className="absolute inset-x-0 bottom-0 h-1/2" />
      <span className="nb-spine absolute left-0 inset-y-0 w-2 rounded-l-sm" style={{ backgroundColor: nb.color }} />
      <span className="nb-mini-rings" aria-hidden>
        {Array.from({ length: 5 }, (_, i) => (
          <i key={i} />
        ))}
      </span>
      <span className="absolute inset-y-0 left-2 right-0 grid place-items-center" style={{ color: nb.color }}>
        <KindIcon nb={nb} size={26} painted />
      </span>
    </span>
  );

  /** Notebooks as cards ('cover' shows a preview of the first page) or as list rows. */
  const grid = (list: Notebook[], sortableGrid: boolean, style: 'cover' | 'compact' = 'compact', withHeader = false) => {
    const asList = layout === 'list';
    const allPicked = list.length > 0 && list.every((n) => picked.has(n.id));
    // The Subject column only when the list mixes subjects and at least one notebook has one.
    const showSubject = mixed && list.some((n) => rootFolder(folders, n.folderId));
    const rowCols = colsFor(showSubject);
    const sortHead = (label: string, s: Sort) =>
      view === 'recent' || needle ? (
        <span>{label}</span>
      ) : (
        <button className={`flex items-center gap-1 hover:text-slate-900 dark:hover:text-white ${sort === s ? 'text-slate-900 dark:text-white' : ''}`} onClick={() => setSort(s)}>
          {label} <SortIcon size={15} />
        </button>
      );
    return (
      <div className={asList ? `${surface} overflow-visible divide-y divide-black/5 dark:divide-white/10` : 'grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-5'}>
        {asList && withHeader && (
          <div className={`hidden md:grid ${rowCols} rounded-t-2xl bg-slate-50/80 dark:bg-white/5 px-3 py-2.5 text-[15px] font-medium text-slate-600 dark:text-slate-300`}>
            {checkBox(allPicked, 'Select all', () => {
              setSelecting(true);
              setPicked((p) => {
                const next = new Set(p);
                for (const n of list) {
                  if (allPicked) next.delete(n.id);
                  else next.add(n.id);
                }
                return next;
              });
            })}
            <span className="pl-[76px]">{sortHead('Notebook', 'name')}</span>
            {showSubject && <span>Subject</span>}
            <span>Pages</span>
            <span>{sortHead('Last Edited', 'recent')}</span>
            <span />
            <span />
          </div>
        )}
        {list.map((nb) => {
          const draggable = sortableGrid && !selecting;
          const dragging = draggable && sortable.dragId === nb.id;
          const showSlot = draggable && reorderable && !!sortable.dragId && !sortable.overDrop;
          const before = showSlot && sortable.overIndex === ids.indexOf(nb.id);
          const after = showSlot && sortable.overIndex === ids.length && nb.id === ids.at(-1);
          const isPicked = picked.has(nb.id);
          const subject = mixed ? rootFolder(folders, nb.folderId) : undefined;
          const first = pageInfo?.first.get(nb.id);
          const drag = draggable ? sortable.itemProps(nb.id) : {};
          const link = (cls: string, children: React.ReactNode) => (
            <Link
              href={openHref(nb)}
              onClick={(e) => {
                e.stopPropagation();
                onCardClick(e, nb);
              }}
              className={cls}
              draggable={false}
            >
              {children}
            </Link>
          );
          const spine = (
            <span
              className="nb-spine absolute left-0 inset-y-0 w-5"
              style={{ backgroundColor: nb.color, backgroundImage: 'linear-gradient(90deg, rgba(0,0,0,.18), rgba(255,255,255,.12) 45%, rgba(0,0,0,.08))' }}
            />
          );
          const rings = (
            <span className="nb-rings" aria-hidden>
              {Array.from({ length: style === 'cover' ? 7 : 6 }, (_, i) => (
                <i key={i} />
              ))}
            </span>
          );
          const subjectChip = subject && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 truncate">
              <span className="h-2 w-2 rounded-full shrink-0" style={{ background: subject.color ?? '#94a3b8' }} />
              {subject.name}
            </span>
          );

          if (asList) {
            const subjectOf = rootFolder(folders, nb.folderId);
            const n = pageInfo?.counts.get(nb.id) ?? 0;
            return (
              <div
                key={nb.id}
                className={`relative group ${rowCols} cursor-pointer px-3 py-2.5 transition-colors ${dragging ? 'opacity-30' : ''} ${
                  isPicked ? 'bg-blue-600/10' : 'hover:bg-slate-50 dark:hover:bg-white/5'
                }`}
                {...drag}
                onClick={(e) => {
                  if (e.defaultPrevented) return;
                  if (selecting) togglePick(nb.id);
                  else router.push(openHref(nb));
                }}
              >
                {before && <div className="absolute left-0 right-0 -top-px h-0.5 bg-blue-500" />}
                {checkBox(isPicked, `Select ${nb.title}`, (e) => {
                  e.stopPropagation();
                  if (!selecting) setSelecting(true);
                  togglePick(nb.id);
                })}
                <span className="flex min-w-0 items-center gap-4">
                  <MiniCover nb={nb} />
                  <span className="min-w-0">
                    {link('display block truncate text-[17px] font-semibold', nb.title)}
                    {!!nb.tags?.length && <span className="block truncate text-xs text-blue-600 dark:text-blue-400">{nb.tags.map((t) => `#${t}`).join(' ')}</span>}
                    <span className="block truncate text-sm text-slate-500 md:hidden">{meta(nb)}</span>
                  </span>
                </span>
                {showSubject && <span className="hidden md:block min-w-0">{subjectOf ? <SubjectPill subject={subjectOf} /> : <span className="text-sm text-slate-400">—</span>}</span>}
                <span className="hidden md:flex items-center gap-2 text-[15px] text-slate-600 dark:text-slate-300 tabular-nums">
                  <FileIcon size={19} className="text-slate-400 shrink-0" />
                  {n} page{n === 1 ? '' : 's'}
                </span>
                <span className="hidden md:flex items-center gap-2 text-[15px] text-slate-600 dark:text-slate-300 tabular-nums">
                  <CalendarIcon size={19} className="text-slate-400 shrink-0" />
                  {timeAgo(nb.updatedAt)}
                </span>
                <span className="grid place-items-center" onClick={(e) => e.stopPropagation()}>
                  {favButton(nb, 'h-9 w-9')}
                </span>
                <span className="grid place-items-center" onClick={(e) => e.stopPropagation()}>
                  {menuFor(nb, 'relative')}
                </span>
              </div>
            );
          }

          return (
            <div key={nb.id} className="relative group pl-2" {...drag}>
              {before && <div className="absolute -left-3 top-0 bottom-0 w-1 rounded bg-blue-500" />}
              {after && <div className="absolute -right-3 top-0 bottom-0 w-1 rounded bg-blue-500" />}
              <div
                className={`nb-cover relative overflow-hidden ${surface} rounded-l-md transition ${selecting ? '' : 'group-hover:-translate-y-0.5 group-hover:shadow-lg'} group-active:scale-[.98] ${
                  dragging ? 'opacity-30' : ''
                } ${isPicked ? 'ring-4 ring-blue-500' : ''} ${style === 'compact' ? 'nb-paper' : ''}`}
                style={style === 'compact' ? ({ '--nb': nb.color } as React.CSSProperties) : undefined}
              >
                {style === 'compact' && <Hills color={nb.color} className="absolute left-5 right-0 top-[30%] h-[28%]" />}
                {spine}
                {pickMark(nb, 'left-8 top-3')}
                {style === 'cover'
                  ? link(
                      'block pl-5',
                      <>
                        <div className="relative h-32 overflow-hidden border-b border-black/5 dark:border-white/10 bg-slate-50 dark:bg-slate-700">
                          {first && <PageThumb page={first} scale={0.3} className="w-full" />}
                        </div>
                        <div className="px-4 pt-3 pb-4 pr-12">
                          <div className="display truncate text-base font-semibold">{nb.title}</div>
                          <div className="mt-0.5 truncate text-sm text-slate-500">{meta(nb)}</div>
                          {subjectChip && <div className="mt-1">{subjectChip}</div>}
                        </div>
                      </>,
                    )
                  : link(
                      'relative flex h-40 flex-col pl-10 pr-4 py-4',
                      <>
                        <span className="flex items-center gap-2 pr-8 text-slate-500">
                          <span style={{ color: nb.color }}>
                            <KindIcon nb={nb} size={44} painted />
                          </span>
                          {subjectChip}
                        </span>
                        <span className="display mt-auto truncate text-[17px] font-semibold">{nb.title}</span>
                        <span className="mt-0.5 truncate pr-8 text-sm text-slate-500">{meta(nb)}</span>
                      </>,
                    )}
                {!selecting &&
                  (style === 'cover'
                    ? favButton(nb, 'absolute top-2 right-2 h-9 w-9 drop-shadow-[0_1px_1px_rgba(255,255,255,.9)]')
                    : favButton(nb, `absolute bottom-3 right-3 h-9 w-9 ${nb.favorite ? '' : 'opacity-0 group-hover:opacity-100'}`))}
              </div>
              {rings}
              {menuFor(nb, style === 'cover' ? 'absolute bottom-3 right-2' : 'absolute top-3 right-3', style === 'cover')}
            </div>
          );
        })}
      </div>
    );
  };

  const sectionTitle = 'text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4';
  const bulkBtn = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40';
  const plainBtn = 'h-10 px-3 rounded-xl text-sm font-medium flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10';
  const dragged = sortable.dragId ? live.find((n) => n.id === sortable.dragId) : undefined;

  return (
    <div className="flex min-h-full">
    {sidebar}
    <main className="lib-main relative isolate flex-1 min-w-0 w-full max-w-[1800px] mx-auto px-6 lg:px-10 pb-28 pt-[max(2rem,env(safe-area-inset-top))]">
      <SignInResult />
      <header className="flex flex-wrap items-center gap-x-3 gap-y-4 mb-8">
        <button
          className="h-10 w-10 grid place-items-center shrink-0 rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 shadow-md transition-colors hover:text-blue-600 dark:hover:text-blue-400 active:scale-95 lg:hidden"
          onClick={toggleSidebar}
          aria-label="Open the sidebar"
          title="Menu"
        >
          <MenuIcon size={20} />
        </button>
        <div className="mr-auto min-w-0">
          {folderId && (
            <nav className="flex flex-wrap items-center gap-1 text-sm text-blue-600 dark:text-blue-400 mb-1 -ml-1">
              <button className="inline-flex items-center gap-0.5 rounded-md px-1" onClick={() => go({})}>
                <BackIcon size={16} /> All
              </button>
              {path.slice(0, -1).map((f) => (
                <button key={f.id} className={`rounded-md px-1 ${sortable.overDrop === f.id ? 'bg-blue-500/20' : ''}`} data-drop-id={f.id} onClick={() => go({ folder: f.id })}>
                  / {f.name}
                </button>
              ))}
            </nav>
          )}
          <h1 className="display flex items-center gap-3 text-[34px] leading-tight font-bold tracking-tight truncate">
            {currentFolder && (
              <span className="shrink-0" style={{ color: currentFolder.color ?? '#94a3b8' }}>
                <FolderIcon size={32} filled />
              </span>
            )}
            {title}
          </h1>
          {all && (
            <p className="text-[15px] text-slate-500 mt-1">
              {shown.length} notebook{shown.length === 1 ? '' : 's'} • {noteCount} note{noteCount === 1 ? '' : 's'}
              {!!subfolders.length && ` • ${subfolders.length} sub-subject${subfolders.length === 1 ? '' : 's'}`}
            </p>
          )}
        </div>
        <label className="relative flex items-center order-last w-full lg:order-none lg:w-auto">
          <SearchIcon size={20} className="absolute left-4 text-slate-500 pointer-events-none" />
          <input
            ref={searchRef}
            type="search"
            placeholder="Search notes, tags, or content…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full lg:w-72 xl:w-[400px] h-12 rounded-2xl bg-white/90 dark:bg-slate-800 ring-1 ring-black/[.06] dark:ring-white/10 shadow-sm pl-12 pr-16 text-[15px] outline-none focus:ring-2 focus:ring-blue-500 placeholder:text-slate-500"
          />
          {!q && (
            <kbd className="pointer-events-none absolute right-3 hidden lg:block rounded-md bg-slate-100 dark:bg-slate-700 px-2 py-0.5 font-sans text-xs text-slate-500">⌘ K</kbd>
          )}
        </label>
        <div className="flex h-12 rounded-2xl bg-white/90 dark:bg-slate-800 ring-1 ring-black/[.06] dark:ring-white/10 shadow-sm p-1" role="group" aria-label="Layout">
          {(['grid', 'list'] as Layout[]).map((l) => (
            <button
              key={l}
              title={l === 'grid' ? 'Grid' : 'List'}
              aria-pressed={layout === l}
              className={`w-11 grid place-items-center rounded-xl ${layout === l ? 'bg-blue-600/10 text-blue-600 dark:text-blue-400' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}
              onClick={() => setLayout(l)}
            >
              {l === 'grid' ? <GridIcon size={22} /> : <ListIcon size={22} />}
            </button>
          ))}
        </div>
        <div className="relative flex">
          <button
            className="h-12 pl-4 pr-4 rounded-l-2xl bg-blue-600 hover:bg-blue-700 text-white text-[15px] font-semibold flex items-center gap-2 shadow-md shadow-blue-600/25 active:scale-95"
            onClick={() => newNotebook('pages', 'blank')}
          >
            <PlusIcon size={20} /> New
          </button>
          <button
            className="h-12 w-11 grid place-items-center rounded-r-2xl bg-blue-600 hover:bg-blue-700 text-white border-l border-white/25 shadow-md shadow-blue-600/25"
            title="More ways to start"
            aria-expanded={newMenu}
            onClick={() => {
              setNewMenu((m) => !m);
              setTemplates(false);
            }}
          >
            <CaretDownIcon size={18} />
          </button>
          {newMenu && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setNewMenu(false)} />
              <div className={`${card} absolute right-0 top-14 z-30 w-64 p-2 text-[15px]`} onClick={() => setNewMenu(false)}>
                <button className={menuItem} onClick={() => newNotebook('pages', 'blank')}>
                  <FileIcon size={20} /> Blank Note
                </button>
                <button className={menuItem} onClick={() => newNotebook('pages', 'lined')}>
                  <HandwriteIcon size={20} /> Handwritten Note
                </button>
                <button
                  className={menuItem}
                  onClick={(e) => {
                    e.stopPropagation();
                    setTemplates((t) => !t);
                  }}
                >
                  <GridIcon size={20} /> From Template
                  <ChevronIcon size={16} className={`ml-auto text-slate-400 transition-transform ${templates ? 'rotate-90' : ''}`} />
                </button>
                {templates && (
                  <div className="ml-8 mb-1 border-l border-black/10 dark:border-white/10 pl-2">
                    {TEMPLATES.map(([t, label]) => (
                      <button key={t} className={`${menuItem} py-1.5 text-sm`} onClick={() => newNotebook('pages', t)}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <button className={menuItem} onClick={() => importRef.current?.click()}>
                  <UploadIcon size={20} /> Import File
                </button>
                <button className={menuItem} onClick={() => scanRef.current?.click()}>
                  <ScanIcon size={20} /> Scan Document
                </button>
                <hr className="border-black/5 dark:border-white/10 my-1" />
                <button className={menuItem} onClick={() => newNotebook('canvas')}>
                  <CanvasIcon size={20} /> Infinite Canvas
                </button>
                <button className={menuItem} onClick={() => setDialog({ kind: 'newFolder', parentId: folderId })}>
                  <FolderIcon size={20} /> {folderId ? 'New Sub-subject' : 'New Subject'}
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {isHome && !needle && !selecting && (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-10">
          {(
            [
              { title: 'New Note', sub: 'Blank note', Icon: PencilIcon, tone: 'bg-violet-50 ring-violet-100 dark:bg-violet-500/10 dark:ring-violet-400/20', ic: 'text-violet-600 dark:text-violet-300', go: () => newNotebook('pages', 'blank') },
              { title: 'Handwrite', sub: 'Use Apple Pencil', Icon: HandwriteIcon, tone: 'bg-orange-50 ring-orange-100 dark:bg-orange-500/10 dark:ring-orange-400/20', ic: 'text-orange-500 dark:text-orange-300', go: () => newNotebook('pages', 'lined') },
              { title: 'Import', sub: 'PDF or image', Icon: ImageIcon, tone: 'bg-sky-50 ring-sky-100 dark:bg-sky-500/10 dark:ring-sky-400/20', ic: 'text-sky-600 dark:text-sky-300', go: () => importRef.current?.click() },
              { title: 'Scan', sub: 'Document to note', Icon: ScanIcon, tone: 'bg-emerald-50 ring-emerald-100 dark:bg-emerald-500/10 dark:ring-emerald-400/20', ic: 'text-emerald-600 dark:text-emerald-300', go: () => scanRef.current?.click() },
            ] as const
          ).map((t) => (
            <button
              key={t.title}
              className={`flex items-center gap-4 rounded-2xl px-5 py-5 text-left ring-1 transition hover:-translate-y-0.5 hover:shadow-md active:scale-[.98] ${t.tone}`}
              onClick={t.go}
            >
              <span className={`shrink-0 ${t.ic}`}>
                <t.Icon size={36} />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-base">{t.title}</span>
                <span className="block text-sm text-slate-500 truncate">{t.sub}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      <input
        ref={importRef}
        type="file"
        accept="application/pdf,.pdf,image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          importFiles(files);
        }}
      />
      <input
        ref={scanRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          importFiles(files, `Scan ${new Date().toLocaleDateString()}`);
        }}
      />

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
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              Design
              <DesignPicker />
            </div>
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
          <h2 className={sectionTitle}>Sub-subjects</h2>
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
                    <span className="shrink-0" style={{ color: f.color ?? '#3b82f6' }}>
                      <FolderIcon size={28} />
                    </span>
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
                          Move into…
                        </button>
                        <button className={`${menuItem} text-red-600`} onClick={() => deleteFolder(f.id)}>
                          Delete subject (keeps notebooks)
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

      {favorites.length > 0 && !selecting && (
        <section className="mb-12">
          <div className="mb-4 flex items-center gap-2.5">
            <StarIcon size={26} filled className="text-amber-400" />
            <h2 className="display text-xl font-bold mr-auto">Favorites</h2>
            <button className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[15px] text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10" onClick={() => go({ view: 'favorites' })}>
              View All <BackIcon size={16} className="rotate-180" />
            </button>
          </div>
          {grid(favorites, false, 'cover')}
        </section>
      )}

      {shown.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <BookIcon size={26} className="text-slate-600 dark:text-slate-300" />
          <h2 className="display text-xl font-bold mr-auto">{needle ? 'Notebooks' : isHome ? 'All Notebooks' : 'Notebooks'}</h2>
          {view !== 'recent' && !needle && (
            <div className="relative">
              <button className={`${plainBtn} ${sortMenu ? 'bg-black/5 dark:bg-white/10' : ''}`} onClick={() => setSortMenu((v) => !v)}>
                Sort: {SORTS.find(([v]) => v === sort)?.[2]} <CaretDownIcon size={14} />
              </button>
              {sortMenu && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setSortMenu(false)} />
                  <div className={`${card} absolute right-0 top-11 z-30 w-52 p-2 text-sm`} onClick={() => setSortMenu(false)}>
                    {SORTS.map(([v, label]) => (
                      <button key={v} className={menuItem} onClick={() => setSort(v)}>
                        <span className="w-4 text-blue-600">{sort === v && <CheckIcon size={16} />}</span>
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {!needle && (
            <div className="relative">
              <button
                className={`h-10 w-10 grid place-items-center rounded-xl ${groupBy !== 'none' || groupMenu ? 'bg-blue-600/10 text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'}`}
                title="Group notebooks"
                onClick={() => setGroupMenu((v) => !v)}
              >
                <FilterIcon size={20} />
              </button>
              {groupMenu && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setGroupMenu(false)} />
                  <div className={`${card} absolute right-0 top-11 z-30 w-52 p-2 text-sm`} onClick={() => setGroupMenu(false)}>
                    <div className="px-2 pt-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Group by</div>
                    {GROUPS.map(([g, label]) => (
                      <button key={g} className={`${menuItem} disabled:opacity-40`} disabled={!groupChoices.includes(g)} onClick={() => setGroupBy(g)}>
                        <span className="w-4 text-blue-600">{groupBy === g && <CheckIcon size={16} />}</span>
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          <button className={`${plainBtn} ${selecting ? 'text-blue-600 dark:text-blue-400' : ''}`} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
            {selecting ? 'Done' : 'Select'}
          </button>
        </div>
      )}

      {shown.length > 0 && groupBy === 'none' && grid(shown, true, 'compact', true)}

      {shown.length > 0 &&
        groupBy !== 'none' &&
        groups.map((g) => {
          const closed = collapsed.has(g.key);
          const fid = g.key.startsWith('f:') ? g.key.slice(2) : g.key === 'unfiled' ? 'root' : undefined;
          return (
            <section key={g.key} className="mb-8">
              <h3
                data-drop-id={fid}
                className={`-mx-2 mb-3 flex items-center gap-2 rounded-lg px-2 py-1 ${fid && sortable.overDrop === fid ? 'ring-2 ring-blue-500 bg-blue-500/10' : ''}`}
              >
                <button className="flex items-center gap-2 text-left" onClick={() => toggleGroup(g.key)}>
                  <ChevronIcon size={16} className={`text-slate-400 transition-transform ${closed ? '' : 'rotate-90'}`} />
                  {g.color &&
                    (fid && fid !== 'root' ? (
                      <span style={{ color: g.color }}>
                        <FolderIcon size={20} filled />
                      </span>
                    ) : (
                      <span className="h-3 w-3 rounded-full" style={{ background: g.color }} />
                    ))}
                  <span className="display text-base font-semibold">{g.label}</span>
                  <span className="text-sm text-slate-400">{g.notebooks.length}</span>
                </button>
                {g.key.startsWith('f:') && (
                  <button className="ml-auto text-sm text-blue-600 dark:text-blue-400" onClick={() => go({ folder: g.key.slice(2) })}>
                    Open
                  </button>
                )}
              </h3>
              {!closed && grid(g.notebooks, true)}
            </section>
          );
        })}

      {busy && !showSettings && (
        <div className={`${card} fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 text-sm`}>{busy}</div>
      )}

      {help && (
        <Dialog title="Help & Feedback" onClose={() => setHelp(false)}>
          <ul className="space-y-3 text-sm">
            <li>
              <b>Write</b> with Apple Pencil. Rest your hand on the screen; it won’t draw or scroll.
            </li>
            <li>
              <b>Scroll and zoom</b> with one or two fingers.
            </li>
            <li>
              <b>Snap shapes:</b> hold the Pencil still at the end of a line, circle or box.
            </li>
            <li>
              <b>Organize</b> notebooks into subjects in the sidebar: hold a notebook and drag it onto one.
            </li>
            <li>
              <b>Search</b> with ⌘K: titles, tags, typed text and (with AI on) your handwriting.
            </li>
            <li>
              <b>Undo / redo</b> with ⌘Z and ⇧⌘Z, or the arrows in the toolbar.
            </li>
          </ul>
        </Dialog>
      )}

      {selecting && (
        <div className={`${card} fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 flex flex-wrap items-center justify-center gap-1 px-3 py-2 text-sm`}>
          <span className="px-2 font-semibold tabular-nums">{picked.size} selected</span>
          <button className={bulkBtn} onClick={() => setPicked(picked.size === shown.length ? new Set() : new Set(ids))}>
            {picked.size === shown.length && shown.length ? 'Select none' : 'Select all'}
          </button>
          <span className="h-6 w-px bg-black/10 dark:bg-white/10 mx-1" />
          <button className={bulkBtn} disabled={!picked.size} onClick={() => setDialog({ kind: 'bulkMove' })}>
            <FolderIcon size={16} /> Move
          </button>
          <button className={bulkBtn} disabled={!picked.size} onClick={() => setDialog({ kind: 'bulkTags' })}>
            <TagIcon size={16} /> Tag
          </button>
          <button
            className={bulkBtn}
            disabled={!picked.size}
            onClick={() => {
              setFavorite([...picked], !live.filter((n) => picked.has(n.id)).every((n) => n.favorite));
              stopSelecting();
            }}
          >
            <StarIcon size={16} /> Favorite
          </button>
          <button
            className={bulkBtn}
            disabled={!picked.size}
            onClick={async () => {
              for (const id of picked) await duplicateNotebook(id);
              stopSelecting();
            }}
          >
            <CopyIcon size={16} /> Duplicate
          </button>
          <button
            className={`${bulkBtn} text-red-600`}
            disabled={!picked.size}
            onClick={() => {
              trashNotebooks([...picked]);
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

      {all && !needle && !shown.length && !subfolders.length && (live.length > 0 || folderId) && (
        <div className="text-center text-slate-500 py-16">
          {folderId ? 'This subject is empty.' : view === 'favorites' ? 'No favorites yet. Tap the star on a notebook.' : 'Nothing here yet.'}{' '}
          <button className="text-blue-600" onClick={() => newNotebook()}>
            Create a notebook here
          </button>
        </div>
      )}
      {dialogs()}

      {dragged && sortable.pos && (
        <div className="fixed z-50 pointer-events-none w-28 -translate-x-1/2 -translate-y-1/2 rotate-3 opacity-90" style={{ left: sortable.pos.x, top: sortable.pos.y }}>
          <NotebookCover nb={dragged} firstPage={pageInfo?.first.get(dragged.id)} className="shadow-2xl" />
        </div>
      )}

    </main>
    </div>
  );
}

export { TagEditor };
