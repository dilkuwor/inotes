import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, type Stroke } from './db';
import { PageDoc, emptyChange } from './pageDoc';
import { addPage, createNotebook, deleteNotebook, getPages } from './repo';

const mkStroke = (pageId: string, id: string, x = 0): Stroke => ({
  id,
  pageId,
  z: x + 1,
  tool: 'pen',
  color: '#000',
  width: 4,
  points: [
    [x, 0, 0.5],
    [x + 10, 10, 0.5],
  ],
});

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('PageDoc', () => {
  it('adds, undoes, redoes and persists strokes', async () => {
    const { pageId } = await createNotebook('Test');
    const doc = await PageDoc.load(pageId);

    doc.apply({ ...emptyChange(), strokesAfter: [mkStroke(pageId, 'a')] });
    await doc.saving;
    expect(await db.strokes.count()).toBe(1);

    doc.undo();
    await doc.saving;
    expect(doc.strokes).toHaveLength(0);
    expect(await db.strokes.count()).toBe(0);
    expect(doc.canRedo).toBe(true);

    doc.redo();
    await doc.saving;
    expect((await PageDoc.load(pageId)).strokes.map((s) => s.id)).toEqual(['a']);
  });

  it('updates (move) and undoes back to the original', async () => {
    const { pageId } = await createNotebook();
    const doc = await PageDoc.load(pageId);
    const s = mkStroke(pageId, 'a');
    doc.apply({ ...emptyChange(), strokesAfter: [s] });
    const moved = { ...s, points: s.points.map(([x, y, p]) => [x + 5, y, p] as [number, number, number]) };
    doc.apply({ ...emptyChange(), strokesBefore: [s], strokesAfter: [moved] });
    await doc.saving;
    expect((await db.strokes.get('a'))?.points[0][0]).toBe(5);

    doc.undo();
    await doc.saving;
    expect((await db.strokes.get('a'))?.points[0][0]).toBe(0);
  });

  it('a new edit clears the redo stack', async () => {
    const { pageId } = await createNotebook();
    const doc = await PageDoc.load(pageId);
    doc.apply({ ...emptyChange(), strokesAfter: [mkStroke(pageId, 'a')] });
    doc.undo();
    doc.apply({ ...emptyChange(), strokesAfter: [mkStroke(pageId, 'b', 20)] });
    expect(doc.canRedo).toBe(false);
    await doc.saving;
  });
});

describe('repo', () => {
  it('orders pages and deletes a notebook with its contents', async () => {
    const { notebookId, pageId } = await createNotebook('NB');
    const p2 = await addPage(notebookId, 'grid');
    expect((await getPages(notebookId)).map((p) => p.id)).toEqual([pageId, p2]);

    const doc = await PageDoc.load(p2);
    doc.apply({ ...emptyChange(), strokesAfter: [mkStroke(p2, 'x')] });
    await doc.saving;

    await deleteNotebook(notebookId);
    expect(await db.notebooks.count()).toBe(0);
    expect(await db.pages.count()).toBe(0);
    expect(await db.strokes.count()).toBe(0);
  });
});
