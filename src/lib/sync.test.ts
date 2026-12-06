import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { applyRemote } from './sync';
import { createNotebook, deleteNotebookForever } from './repo';

const stroke = (id: string, pageId: string, color = '#000') => ({
  id,
  pageId,
  z: 1,
  tool: 'pen' as const,
  color,
  width: 2,
  points: [[0, 0, 0.5]] as [number, number, number][],
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('change tracking', () => {
  it('records adds, updates and deletes on synced tables', async () => {
    const { notebookId, pageId } = await createNotebook('A');
    const keys = (await db.changes.toArray()).map((c) => c.key).sort();
    expect(keys).toEqual([`notebooks/${notebookId}`, `pages/${pageId}`]);

    await db.changes.clear();
    await db.notebooks.update(notebookId, { title: 'B' });
    expect((await db.changes.toArray()).map((c) => c.key)).toEqual([`notebooks/${notebookId}`]);

    await db.changes.clear();
    await db.strokes.add(stroke('s1', pageId));
    await db.strokes.where('pageId').equals(pageId).delete();
    expect((await db.changes.toArray()).map((c) => c.key)).toEqual(['strokes/s1']);
    expect(await db.strokes.get('s1')).toBeUndefined();
  });

  it('records deletes from clear() and cascades', async () => {
    const { notebookId, pageId } = await createNotebook('A');
    await db.strokes.add(stroke('s1', pageId));
    await db.changes.clear();
    await deleteNotebookForever(notebookId);
    const keys = (await db.changes.toArray()).map((c) => c.key).sort();
    expect(keys).toEqual([`notebooks/${notebookId}`, `pages/${pageId}`, 'strokes/s1']);

    await db.strokes.add(stroke('s2', 'p'));
    await db.changes.clear();
    await db.strokes.clear();
    expect((await db.changes.toArray()).map((c) => c.key)).toEqual(['strokes/s2']);
  });

  it('does not track the changes table or local-only tables', async () => {
    await db.pageText.put({ pageId: 'x', text: 'hi', updatedAt: 1 });
    expect(await db.changes.count()).toBe(0);
  });
});

describe('applyRemote', () => {
  it('applies remote records without queueing them for push', async () => {
    await applyRemote([{ tbl: 'strokes', id: 's1', t: 5, deleted: false, data: stroke('s1', 'p1') }]);
    expect(await db.strokes.get('s1')).toBeTruthy();
    expect(await db.changes.count()).toBe(0);

    const touched = new Set<string>();
    await applyRemote([{ tbl: 'strokes', id: 's1', t: 6, deleted: true, data: null }], touched);
    expect(await db.strokes.get('s1')).toBeUndefined();
    expect([...touched]).toEqual(['p1']);
    expect(await db.changes.count()).toBe(0);
  });

  it('syncs section markers and subject colors as ordinary fields', async () => {
    const page = { id: 'p9', notebookId: 'n9', order: 0, template: 'lined' as const, updatedAt: 1, section: { name: 'Lab', color: '#16a34a' } };
    const folder = { id: 'f9', name: 'Bio', color: '#dc2626', createdAt: 1, updatedAt: 1 };
    await applyRemote([
      { tbl: 'pages', id: 'p9', t: 5, deleted: false, data: page },
      { tbl: 'folders', id: 'f9', t: 5, deleted: false, data: folder },
    ]);
    expect((await db.pages.get('p9'))?.section).toEqual({ name: 'Lab', color: '#16a34a' });
    expect((await db.folders.get('f9'))?.color).toBe('#dc2626');
    await db.pages.update('p9', { section: { name: 'Lab 2', color: '#000' } });
    expect((await db.changes.toArray()).map((c) => c.key)).toEqual(['pages/p9']);
  });

  it('keeps a newer local edit and drops an older one', async () => {
    await db.strokes.add(stroke('s1', 'p1', 'red'));
    const local = (await db.changes.get('strokes/s1'))!;

    await applyRemote([{ tbl: 'strokes', id: 's1', t: local.t - 1000, deleted: false, data: stroke('s1', 'p1', 'blue') }]);
    expect((await db.strokes.get('s1'))!.color).toBe('red');
    expect(await db.changes.get('strokes/s1')).toBeTruthy();

    await applyRemote([{ tbl: 'strokes', id: 's1', t: local.t + 1000, deleted: false, data: stroke('s1', 'p1', 'green') }]);
    expect((await db.strokes.get('s1'))!.color).toBe('green');
    expect(await db.changes.get('strokes/s1')).toBeUndefined();
  });

  it('keeps an asset blob when metadata arrives again', async () => {
    const blob = new Blob(['x']);
    await db.assets.add({ id: 'a1', blob, width: 1, height: 1 });
    await db.changes.clear();
    const missing: string[] = [];
    await applyRemote([{ tbl: 'assets', id: 'a1', t: 9, deleted: false, data: { id: 'a1', width: 1, height: 1 } }], new Set(), missing);
    expect((await db.assets.get('a1'))!.blob).toBeTruthy();
    expect(missing).toEqual([]);
    await applyRemote([{ tbl: 'assets', id: 'a2', t: 9, deleted: false, data: { id: 'a2', width: 1, height: 1 } }], new Set(), missing);
    expect(missing).toEqual(['a2']);
  });
});
