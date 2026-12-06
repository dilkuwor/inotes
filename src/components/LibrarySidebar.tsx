'use client';

import { useState } from 'react';
import type { Folder, Notebook } from '@/lib/db';
import { COVER_COLORS, deleteFolder, isInside, setFolderColor } from '@/lib/repo';
import { AccountButton } from './Account';
import { BackIcon, BookIcon, ChevronIcon, ClockIcon, CloseIcon, FolderIcon, HelpIcon, InboxIcon, MoreIcon, PlusIcon, SettingsIcon, StarIcon, TagIcon, TrashIcon } from './icons';

export interface LibraryPlace {
  folderId?: string;
  tag?: string;
  view?: string | null;
}

export const RECENT_DAYS = 7;

const row = 'group/row relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[15px]';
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
  onSettings,
  onHelp,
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
  /** Fold the sidebar to icons, or open it again (wide screens). */
  onCollapse: () => void;
  onSettings: () => void;
  onHelp: () => void;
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
  const count = (n: number) => <span className="ml-auto text-sm tabular-nums text-slate-500">{n || ''}</span>;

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
          style={{ paddingLeft: 12 + depth * 16 }}
        >
          <button
            className={`-ml-2 -mr-1.5 h-5 w-4 grid place-items-center rounded text-slate-400 ${kids.length ? '' : 'invisible'}`}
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
          <button className="flex flex-1 min-w-0 items-center gap-3" onClick={() => go({ folder: f.id })}>
            <span className="shrink-0" style={{ color: f.color ?? '#94a3b8' }}>
              <FolderIcon size={22} filled />
            </span>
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

  const heading = 'px-3 pt-4 pb-1.5 text-sm font-medium text-slate-500 flex items-center';

  /** Folded to a strip of icons (wide screens): labels and counts go, every item keeps its icon. */
  const body = (drawer: boolean) => {
    const rail = !drawer && !pinned;
    const label = (t: React.ReactNode) => (rail ? <span className="sr-only">{t}</span> : t);
    const num = (n: number) => (rail ? null : count(n));
    const item = rail ? `${row} justify-center !px-0 h-11` : row;
    const nav = (on: boolean, title: string, onClick: () => void, icon: React.ReactNode, n?: number, drop?: string) => (
      <li>
        <button
          data-drop-id={drop}
          title={rail ? title : undefined}
          className={`${item} ${drop && overDrop === drop ? 'ring-2 ring-blue-500 bg-blue-500/10' : active(on)}`}
          onClick={onClick}
        >
          {icon} {label(title)} {n !== undefined && num(n)}
        </button>
      </li>
    );
    return (
      <div className="flex h-full flex-col">
        <nav className={`flex-1 overflow-y-auto overflow-x-hidden pt-[max(1.25rem,env(safe-area-inset-top))] ${rail ? 'px-3' : 'p-3'}`}>
          <div className={`flex items-center pb-5 ${rail ? 'justify-center' : 'justify-between pl-2'}`}>
            <span className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon.svg" alt="iNotes" className="h-8 w-8" />
              {!rail && <span className="display text-[22px] font-bold tracking-tight">iNotes</span>}
            </span>
            {drawer && (
              <button className="h-9 w-9 grid place-items-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10" onClick={onClose} title="Close">
                <CloseIcon size={20} />
              </button>
            )}
          </div>
          <ul className="space-y-0.5">
            {nav(isHome, 'All Notebooks', () => go({}), <BookIcon size={22} />, notebooks.length)}
            {nav(place.view === 'favorites', 'Favorites', () => go({ view: 'favorites' }), <StarIcon size={22} />, notebooks.filter((n) => n.favorite).length)}
            {nav(place.view === 'recent', 'Recent', () => go({ view: 'recent' }), <ClockIcon size={22} />, notebooks.filter((n) => n.updatedAt >= recentCut).length)}
            {nav(place.view === 'unfiled', 'Unfiled', () => go({ view: 'unfiled' }), <InboxIcon size={22} />, notebooks.filter((n) => !n.folderId || !known.has(n.folderId)).length, 'root')}
            {nav(place.view === 'trash', 'Trash', () => go({ view: 'trash' }), <TrashIcon size={22} />, trashCount)}
          </ul>
          <hr className="mx-3 mt-3 border-black/5 dark:border-white/10" />

          {rail ? (
            <ul className="mt-3 space-y-0.5">
              {children(undefined).map((f) => (
                <li key={f.id}>
                  <button
                    data-drop-id={f.id}
                    title={f.name}
                    className={`${item} ${overDrop === f.id ? 'ring-2 ring-blue-500 bg-blue-500/10' : active(place.folderId === f.id)}`}
                    onClick={() => go({ folder: f.id })}
                  >
                    <span style={{ color: f.color ?? '#94a3b8' }}>
                      <FolderIcon size={22} filled />
                    </span>
                    <span className="sr-only">{f.name}</span>
                  </button>
                </li>
              ))}
              <li>
                <button title="New subject" className={`${item} text-slate-500 hover:bg-black/5 dark:hover:bg-white/10`} onClick={() => onNewSubject()}>
                  <PlusIcon size={20} />
                </button>
              </li>
            </ul>
          ) : (
            <>
              <div className={heading}>
                Subjects
                <button className="ml-auto h-6 w-6 grid place-items-center rounded-md hover:bg-black/5 dark:hover:bg-white/10" title="New subject" onClick={() => onNewSubject()}>
                  <PlusIcon size={18} />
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
                          <TagIcon size={20} className="text-slate-400" />
                          <span className="truncate">#{t}</span>
                          {count(notebooks.filter((n) => n.tags?.includes(t)).length)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </nav>
        <div className={`relative shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${rail ? 'px-3 pt-3' : 'p-3'}`}>
          {!rail && (
            <div className="mb-2 border-b border-black/5 dark:border-white/10 pb-2 empty:hidden">
              <AccountButton variant="row" />
            </div>
          )}
          <button
            title={rail ? 'Settings' : undefined}
            className={`${item} ${active(settingsOpen)}`}
            onClick={() => {
              onSettings();
              onClose();
            }}
          >
            <SettingsIcon size={22} /> {label('Settings')}
          </button>
          <button
            title={rail ? 'Help & Feedback' : undefined}
            className={`${item} hover:bg-black/5 dark:hover:bg-white/10`}
            onClick={() => {
              onHelp();
              onClose();
            }}
          >
            <HelpIcon size={22} /> {label('Help & Feedback')}
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {open && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black/30" onClick={onClose}>
          <aside
            className="absolute left-0 top-0 bottom-0 w-80 max-w-[85vw] bg-slate-50 dark:bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {body(true)}
          </aside>
        </div>
      )}
      <aside
        className={`hidden lg:block sticky top-0 h-dvh shrink-0 border-r border-black/5 dark:border-white/10 bg-white/50 dark:bg-slate-900/60 transition-[width] duration-200 ${pinned ? 'w-72' : 'w-[76px]'}`}
      >
        {body(false)}
        {/* LoomStudio-style: a round button on the sidebar's edge folds it to icons and back. */}
        <button
          type="button"
          onClick={onCollapse}
          aria-label={pinned ? 'Collapse the sidebar' : 'Expand the sidebar'}
          aria-expanded={pinned}
          title={pinned ? 'Collapse' : 'Expand'}
          className="absolute -right-3.5 top-7 z-30 grid h-7 w-7 place-items-center rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-slate-800 text-slate-500 shadow-md transition-colors hover:text-blue-600 dark:hover:text-blue-400"
        >
          <BackIcon size={14} className={`transition-transform ${pinned ? '' : 'rotate-180'}`} />
        </button>
      </aside>
    </>
  );
}
