import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, type Folder, type Notebook } from './db';
import { groupNotebooks } from './grouping';
import { addNotebookTags, createFolder, createNotebook, moveNotebooks, setFavorite, trashNotebooks } from './repo';

const nb = (id: string, extra: Partial<Notebook> = {}): Notebook => ({ id, title: id, color: '#000', favorite: false, createdAt: 0, updatedAt: 0, ...extra });
const folder = (id: string, name: string, parentId?: string, order?: number): Folder => ({ id, name, parentId, order, createdAt: 0, updatedAt: 0 });

describe('groupNotebooks', () => {
  const folders = [folder('bio', 'Biology', undefined, 1), folder('cells', 'Cells', 'bio'), folder('math', 'Math', undefined, 0)];

  it('groups by top-level subject, in subject order, with Unfiled last', () => {
    const g = groupNotebooks([nb('a', { folderId: 'cells' }), nb('b'), nb('c', { folderId: 'math' }), nb('d', { folderId: 'bio' })], 'subject', folders);
    expect(g.map((x) => [x.label, x.notebooks.map((n) => n.id)])).toEqual([
      ['Math', ['c']],
      ['Biology', ['a', 'd']],
      ['Unfiled', ['b']],
    ]);
  });

  it('lists a notebook under each of its tags', () => {
    const g = groupNotebooks([nb('a', { tags: ['exam', 'lab'] }), nb('b', { tags: ['exam'] }), nb('c')], 'tag', folders);
    expect(g.map((x) => [x.label, x.notebooks.map((n) => n.id)])).toEqual([
      ['#exam', ['a', 'b']],
      ['#lab', ['a']],
      ['No tags', ['c']],
    ]);
  });

  it('groups by date', () => {
    const now = new Date(2026, 5, 20, 12).getTime();
    const day = 86_400_000;
    const g = groupNotebooks([nb('old', { updatedAt: now - 90 * day }), nb('today', { updatedAt: now - 1000 }), nb('yest', { updatedAt: now - day })], 'date', [], now);
    expect(g.map((x) => x.label)).toEqual(['Today', 'Yesterday', 'Older']);
  });

  it('returns one group for none', () => {
    expect(groupNotebooks([nb('a')], 'none', [])).toHaveLength(1);
  });
});

describe('bulk notebook operations', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });

  it('moves, tags, favorites and trashes several notebooks', async () => {
    const f = await createFolder('Bio');
    const { notebookId: a } = await createNotebook('A');
    const { notebookId: b } = await createNotebook('B');
    await db.notebooks.update(a, { tags: ['old'] });
    await moveNotebooks([a, b], f);
    await addNotebookTags([a, b], ['#Exam']);
    await setFavorite([a, b], true);
    let list = await db.notebooks.bulkGet([a, b]);
    expect(list.map((n) => [n?.folderId, n?.tags, n?.favorite])).toEqual([
      [f, ['old', 'exam'], true],
      [f, ['exam'], true],
    ]);
    expect((await db.folders.get(f))?.color).toMatch(/^#/);
    await trashNotebooks([a, b]);
    list = await db.notebooks.bulkGet([a, b]);
    expect(list.every((n) => !!n?.deletedAt)).toBe(true);
  });
});
