import type { Folder, Notebook } from './db';

export type GroupBy = 'none' | 'subject' | 'tag' | 'date';

export interface Group {
  key: string;
  label: string;
  color?: string;
  notebooks: Notebook[];
}

/** The top-level subject a folder belongs to. */
export function rootFolder(folders: Folder[], id?: string): Folder | undefined {
  const byId = new Map(folders.map((f) => [f.id, f]));
  let f = id ? byId.get(id) : undefined;
  for (let guard = 0; f?.parentId && byId.has(f.parentId) && guard < 100; guard++) f = byId.get(f.parentId);
  return f;
}

const DAY = 86_400_000;

function dateBucket(t: number, now: number): [string, string] {
  const d = new Date(now);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (t >= today) return ['0', 'Today'];
  if (t >= today - DAY) return ['1', 'Yesterday'];
  if (t >= today - 6 * DAY) return ['2', 'This week'];
  if (t >= new Date(d.getFullYear(), d.getMonth(), 1).getTime() || t >= today - 30 * DAY) return ['3', 'This month'];
  return ['4', 'Older'];
}

/** Splits notebooks (already sorted) into labelled groups, keeping their order inside each group. */
export function groupNotebooks(nbs: Notebook[], by: GroupBy, folders: Folder[], now = Date.now()): Group[] {
  if (by === 'none') return [{ key: 'all', label: '', notebooks: nbs }];
  const groups = new Map<string, Group>();
  const add = (key: string, label: string, nb: Notebook, color?: string) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label, color, notebooks: [] }));
    g.notebooks.push(nb);
  };
  for (const nb of nbs) {
    if (by === 'subject') {
      const f = rootFolder(folders, nb.folderId);
      if (f) add(`f:${f.id}`, f.name, nb, f.color);
      else add('unfiled', 'Unfiled', nb);
    } else if (by === 'tag') {
      if (nb.tags?.length) for (const t of nb.tags) add(`t:${t}`, `#${t}`, nb);
      else add('untagged', 'No tags', nb);
    } else {
      const [k, label] = dateBucket(nb.updatedAt, now);
      add(`d:${k}`, label, nb);
    }
  }
  const list = [...groups.values()];
  if (by === 'date') return list.sort((a, b) => a.key.localeCompare(b.key));
  const last = by === 'subject' ? 'unfiled' : 'untagged';
  const order = (g: Group) => {
    if (by !== 'subject' || g.key === last) return 0;
    return folders.find((f) => `f:${f.id}` === g.key)?.order ?? Infinity;
  };
  return list.sort((a, b) => {
    if (a.key === last) return 1;
    if (b.key === last) return -1;
    return order(a) - order(b) || a.label.localeCompare(b.label);
  });
}
