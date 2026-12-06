import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, type Page } from './db';
import { orderForMoveSection, orderForMoveToSection, sectionsOf } from './sections';
import {
  addPage,
  addSection,
  createNotebook,
  duplicateNotebook,
  getPages,
  movePage,
  movePagesToSection,
  moveSection,
  removeSection,
  startSection,
  trashPage,
} from './repo';

const pg = (id: string, order: number, section?: string): Page => ({
  id,
  notebookId: 'n',
  order,
  template: 'lined',
  updatedAt: 0,
  ...(section ? { section: { name: section, color: '#000' } } : {}),
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('sectionsOf', () => {
  it('splits pages at markers and keeps a leading unnamed group', () => {
    const s = sectionsOf([pg('a', 0), pg('b', 1, 'One'), pg('c', 2), pg('d', 3, 'Two')]);
    expect(s.map((x) => [x.startId, x.name, x.pages.map((p) => p.id)])).toEqual([
      [undefined, '', ['a']],
      ['b', 'One', ['b', 'c']],
      ['d', 'Two', ['d']],
    ]);
  });

  it('has a single unnamed group when there are no markers', () => {
    expect(sectionsOf([pg('a', 0), pg('b', 1)])).toHaveLength(1);
  });
});

describe('ordering helpers', () => {
  const pages = [pg('a', 0), pg('b', 1, 'One'), pg('c', 2), pg('d', 3, 'Two'), pg('e', 4)];

  it('moves pages to the end of a section, never moving section starts', () => {
    expect(orderForMoveToSection(pages, ['a', 'e', 'd'], 'b')).toEqual(['b', 'c', 'a', 'e', 'd']);
  });

  it('moves pages into the leading group, creating it when missing', () => {
    expect(orderForMoveToSection(pages, ['e'], undefined)).toEqual(['a', 'e', 'b', 'c', 'd']);
    const noLead = [pg('b', 0, 'One'), pg('c', 1)];
    expect(orderForMoveToSection(noLead, ['c'], undefined)).toEqual(['c', 'b']);
  });

  it('swaps whole section blocks but never moves above the unnamed group', () => {
    expect(orderForMoveSection(pages, 'd', -1)).toEqual(['a', 'd', 'e', 'b', 'c']);
    expect(orderForMoveSection(pages, 'b', -1)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(orderForMoveSection(pages, 'd', 1)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('section repo operations', () => {
  const ids = async (nb: string) => (await getPages(nb)).map((p) => [p.id, p.section?.name ?? null]);

  it('starts, moves pages into, reorders and removes sections', async () => {
    const { notebookId, pageId: p1 } = await createNotebook('N');
    const p2 = await addPage(notebookId, 'lined');
    const s1 = await addSection(notebookId, 'Biology', 'lined');
    const p3 = await addPage(notebookId, 'lined');
    await startSection(p2, 'Intro');
    expect(await ids(notebookId)).toEqual([
      [p1, null],
      [p2, 'Intro'],
      [s1, 'Biology'],
      [p3, null],
    ]);
    await movePagesToSection(notebookId, [p1], p2);
    await moveSection(notebookId, s1, -1);
    expect((await getPages(notebookId)).map((p) => p.id)).toEqual([s1, p3, p2, p1]);
    await removeSection(s1);
    expect(sectionsOf(await getPages(notebookId)).map((s) => s.name)).toEqual(['', 'Intro']);
  });

  it('hands a section marker on when its first page is trashed or moved away', async () => {
    const { notebookId: a } = await createNotebook('A');
    const { notebookId: b } = await createNotebook('B');
    const s = await addSection(a, 'Lab', 'lined');
    const next = await addPage(a, 'lined');
    await trashPage(s);
    expect((await db.pages.get(next))?.section?.name).toBe('Lab');
    await movePage(next, b);
    const moved = await db.pages.get(next);
    expect(moved?.notebookId).toBe(b);
    expect(moved?.section).toBeUndefined();
  });

  it('keeps sections when duplicating a notebook', async () => {
    const { notebookId } = await createNotebook('A');
    await addSection(notebookId, 'Lab', 'lined');
    const copy = await duplicateNotebook(notebookId);
    expect((await getPages(copy!)).map((p) => p.section?.name ?? null)).toEqual([null, 'Lab']);
  });
});
