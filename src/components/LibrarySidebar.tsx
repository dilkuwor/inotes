'use client';

import { useState } from 'react';
import type { Folder, Notebook } from '@/lib/db';
import { COVER_COLORS, deleteFolder, isInside, setFolderColor } from '@/lib/repo';
import { AccountButton } from './Account';
import { BookIcon, ChevronIcon, ClockIcon, InboxIcon, MoreIcon, PlusIcon, SearchIcon, SettingsIcon, SidebarIcon, StarIcon, TagIcon, TrashIcon } from './icons';

export interface LibraryPlace {
  folderId?: string;
  tag?: string;
  view?: string | null;
}

export const RECENT_DAYS = 7;

const row = 'group/row relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm';
const card = 'rounded-2xl bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10';
const menuItem = 'flex w-full items-center gap-3 px-2 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left';

/** Number of notebooks a subject holds, including its sub-subjects. */
export function subjectCount(folders: Folder[], notebooks: Notebook[], id: string) {
  return notebooks.filter((n) => isInside(folders, n.folderId, id)).length;
}

export default function LibrarySidebar({
  folders,
  notebooks,
  tags,
  trashCount,
  place,
  overDrop,
  open,
  pinned,
  onClose,
  onCollapse,
  query,
  onQuery,
  onSettings,
  settingsOpen,
  onGo,
  onNewSubject,
  onRenameSubject,
  onMoveSubject,
}: {
  folders: Folder[];
  notebooks: Notebook[];
  tags: string[];
  trashCount: number;
  place: LibraryPlace;
  overDrop: string | null;
  /** Drawer open (small screens). */
  open: boolean;
  /** Shown as a column on wide screens. */
  pinned: boolean;
  onClose: () => void;
  /** Hide the pinned sidebar (wide screens). */
  onCollapse: () => void;
  query: string;
  onQuery: (q: string) => void;
  onSettings: () => void;
  settingsOpen: boolean;
  onGo: (q: Record<string, string | undefined>) => void;
  onNewSubject: (parentId?: string) => void;
  onRenameSubject: (f: Folder) => void;
  onMoveSubject: (f: Folder) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<string | null>(null);

  const recentCut = Date.now() - RECENT_DAYS * 86_400_000;
  const known = new Set(folders.map((f) => f.id));
  const isHome = !place.folderId && !place.tag && !place.view;
  const go = (q: Record<string, string | undefined>) => {
    onGo(q);
    onClose();
  };
  const active = (on: boolean) => (on ? 'bg-blue-600/10 text-blue-700 dark:text-blue-300 font-semibold' : 'hover:bg-black/5 dark:hover:bg-white/10');
  const count = (n: number) => <span className="ml-auto text-xs tabular-nums text-slate-400">{n || ''}</span>;

  const children = (parent?: string) =>
    folders.filter((f) => f.parentId === parent || (parent === undefined && f.parentId && !known.has(f.parentId))).sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.name.localeCompare(b.name));

  const subject = (f: Folder, depth: number): React.ReactNode => {
    const kids = children(f.id);
    const isOpen = expanded.has(f.id) || (!!place.folderId && place.folderId !== f.id && isInside(folders, place.folderId, f.id));
    return (
      <li key={f.id}>
        <div
          data-drop-id={f.id}
          className={`${row} ${overDrop === f.id ? 'ring-2 ring-blue-500 bg-blue-500/10' : active(place.folderId === f.id)}`}
          style={{ paddingLeft: 10 + depth * 14 }}
        >
          <button
            className={`-ml-1 h-5 w-5 grid place-items-center rounded text-slate-400 ${kids.length ? '' : 'invisible'}`}
            title={isOpen ? 'Collapse' : 'Expand'}
            onClick={() =>
              setExpanded((s) => {
                const n = new Set(s);
                if (isOpen) n.delete(f.id);
                else n.add(f.id);
                return n;
              })
            }
          >
            <ChevronIcon size={14} className={`transition-transform ${isOpen ? 'rotate-90' : ''}`} />
          </button>
          <button className="flex flex-1 min-w-0 items-center gap-2.5" onClick={() => go({ folder: f.id })}>
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: f.color ?? '#94a3b8' }} />
            <span className="truncate">{f.name}</span>
          </button>
          {count(subjectCount(folders, notebooks, f.id))}
          <button
            className="h-6 w-6 grid place-items-center rounded-md text-slate-500 hover:bg-black/10 dark:hover:bg-white/10 opacity-60 group-hover/row:opacity-100"
            title="Subject options"
            onClick={() => setMenu(menu === f.id ? null : f.id)}
          >
            <MoreIcon size={14} />
          </button>
          {menu === f.id && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} />
              <div className={`${card} absolute left-6 top-8 z-50 w-56 p-2 font-normal text-slate-900 dark:text-slate-100`} onClick={() => setMenu(null)}>
                <div className="flex flex-wrap gap-1.5 px-2 py-2" onClick={(e) => e.stopPropagation()}>
                  {COVER_COLORS.map((c) => (
                    <button
                      key={c}
                      title="Subject color"
                      className={`h-6 w-6 rounded-full ring-offset-2 ring-offset-white dark:ring-offset-slate-800 ${f.color === c ? 'ring-2 ring-blue-500' : ''}`}
                      style={{ background: c }}
                      onClick={() => {
                        setFolderColor(f.id, c);
                        setMenu(null);
                      }}
                    />
                  ))}
                </div>
                <button className={menuItem} onClick={() => onRenameSubject(f)}>
                  Rename…
                </button>
                <button className={menuItem} onClick={() => onNewSubject(f.id)}>
                  New sub-subject…
                </button>
                <button className={menuItem} onClick={() => onMoveSubject(f)}>
                  Move into…
                </button>
                <hr className="border-black/5 dark:border-white/10 my-1" />
                <button
                  className={`${menuItem} text-red-600`}
                  onClick={() => {
                    deleteFolder(f.id);
                    if (place.folderId === f.id) go({});
                  }}
                >
                  Delete subject (keeps notebooks)
                </button>
              </div>
            </>
          )}
        </div>
        {isOpen && kids.length > 0 && <ul>{kids.map((k) => subject(k, depth + 1))}</ul>}
      </li>
    );
  };

  const heading = 'px-2.5 pt-5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center';

  const body = (drawer: boolean) => (
    <div className="flex h-full flex-col">
    <nav className="flex-1 overflow-y-auto p-3 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex items-center justify-between pl-2.5 pb-3">
        <span className="display text-xl font-bold tracking-tight">iNotes</span>
        <button
          className="h-9 w-9 grid place-items-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white"
          onClick={drawer ? onClose : onCollapse}
          title="Hide sidebar"
        >
          <SidebarIcon size={20} />
        </button>
      </div>
      <label className="relative flex items-center mb-3">
        <SearchIcon size={16} className="absolute left-2.5 text-slate-400 pointer-events-none" />
        <input
          type="search"
          placeholder="Search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && drawer && onClose()}
          className="w-full h-9 rounded-lg bg-black/5 dark:bg-white/10 pl-8 pr-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 placeholder:text-slate-500"
        />
      </label>
      <ul className="space-y-0.5">
        <li>
          <button className={`${row} ${active(isHome)}`} onClick={() => go({})}>
            <BookIcon size={18} /> All notebooks {count(notebooks.length)}
          </button>
        </li>
        <li>
          <button className={`${row} ${active(place.view === 'favorites')}`} onClick={() => go({ view: 'favorites' })}>
            <StarIcon size={18} /> Favorites {count(notebooks.filter((n) => n.favorite).length)}
          </button>
        </li>
        <li>
          <button className={`${row} ${active(place.view === 'recent')}`} onClick={() => go({ view: 'recent' })}>
            <ClockIcon size={18} /> Recent {count(notebooks.filter((n) => n.updatedAt >= recentCut).length)}
          </button>
        </li>
        <li>
          <button
            data-drop-id="root"
            className={`${row} ${overDrop === 'root' ? 'ring-2 ring-blue-500 bg-blue-500/10' : active(place.view === 'unfiled')}`}
            onClick={() => go({ view: 'unfiled' })}
          >
            <InboxIcon size={18} /> Unfiled {count(notebooks.filter((n) => !n.folderId || !known.has(n.folderId)).length)}
          </button>
        </li>
      </ul>

      <div className={heading}>
        Subjects
        <button className="ml-auto h-6 w-6 grid place-items-center rounded-md hover:bg-black/5 dark:hover:bg-white/10" title="New subject" onClick={() => onNewSubject()}>
          <PlusIcon size={16} />
        </button>
      </div>
      {folders.length ? (
        <ul className="space-y-0.5">{children(undefined).map((f) => subject(f, 0))}</ul>
      ) : (
        <button className="mx-2.5 text-left text-sm text-blue-600 dark:text-blue-400" onClick={() => onNewSubject()}>
          + Add a subject, like “Biology” or “Work”
        </button>
      )}

      {tags.length > 0 && (
        <>
          <div className={heading}>Tags</div>
          <ul className="space-y-0.5">
            {tags.map((t) => (
              <li key={t}>
                <button className={`${row} ${active(place.tag === t)}`} onClick={() => go({ tag: t })}>
                  <TagIcon size={16} className="text-slate-400" />
                  <span className="truncate">#{t}</span>
                  {count(notebooks.filter((n) => n.tags?.includes(t)).length)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <ul className="mt-5 pt-3 border-t border-black/5 dark:border-white/10">
        <li>
          <button className={`${row} ${active(place.view === 'trash')}`} onClick={() => go({ view: 'trash' })}>
            <TrashIcon size={18} /> Trash {count(trashCount)}
          </button>
        </li>
      </ul>
    </nav>
    <div className="relative shrink-0 border-t border-black/5 dark:border-white/10 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] space-y-0.5">
      <AccountButton variant="row" />
      <button
        className={`${row} ${active(settingsOpen)}`}
        onClick={() => {
          onSettings();
          onClose();
        }}
      >
        <SettingsIcon size={18} /> Settings
      </button>
    </div>
    </div>
  );

  return (
    <>
      {open && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black/30" onClick={onClose}>
          <aside
            className="absolute left-0 top-0 bottom-0 w-72 bg-slate-50 dark:bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {body(true)}
          </aside>
        </div>
      )}
      <aside className={`hidden ${pinned ? 'lg:block' : ''} sticky top-0 h-dvh w-64 shrink-0 border-r border-black/5 dark:border-white/10 bg-slate-100/60 dark:bg-slate-900/60`}>
        {body(false)}
      </aside>
    </>
  );
}
