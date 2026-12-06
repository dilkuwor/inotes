import { db, uid, type Notebook, type Template } from './db';

export const COVER_COLORS = ['#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#475569'];

export async function createNotebook(title = 'Untitled notebook', template: Template = 'lined') {
  const now = Date.now();
  const nb: Notebook = {
    id: uid(),
    title,
    color: COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)],
    favorite: false,
    createdAt: now,
    updatedAt: now,
  };
  const pageId = uid();
  await db.transaction('rw', db.notebooks, db.pages, async () => {
    await db.notebooks.add(nb);
    await db.pages.add({ id: pageId, notebookId: nb.id, order: 0, template, updatedAt: now });
  });
  return { notebookId: nb.id, pageId };
}

export async function getPages(notebookId: string) {
  const pages = await db.pages.where('notebookId').equals(notebookId).toArray();
  return pages.sort((a, b) => a.order - b.order);
}

export async function addPage(notebookId: string, template: Template, backgroundId?: string) {
  const pages = await getPages(notebookId);
  const order = (pages.at(-1)?.order ?? -1) + 1;
  const id = uid();
  const now = Date.now();
  await db.transaction('rw', db.pages, db.notebooks, async () => {
    await db.pages.add({ id, notebookId, order, template, backgroundId, updatedAt: now });
    await db.notebooks.update(notebookId, { updatedAt: now });
  });
  return id;
}

export async function deletePage(pageId: string) {
  await db.transaction('rw', [db.pages, db.strokes, db.items, db.assets, db.notebooks], async () => {
    const page = await db.pages.get(pageId);
    if (!page) return;
    const items = await db.items.where('pageId').equals(pageId).toArray();
    const assetIds = items.filter((i) => i.type === 'image').map((i) => i.data);
    if (page.backgroundId) assetIds.push(page.backgroundId);
    await db.assets.bulkDelete(assetIds);
    await db.items.where('pageId').equals(pageId).delete();
    await db.strokes.where('pageId').equals(pageId).delete();
    await db.pages.delete(pageId);
    await db.notebooks.update(page.notebookId, { updatedAt: Date.now() });
  });
}

export async function deleteNotebook(notebookId: string) {
  await db.transaction('rw', [db.pages, db.strokes, db.items, db.assets, db.notebooks], async () => {
    for (const p of await getPages(notebookId)) await deletePage(p.id);
    await db.notebooks.delete(notebookId);
  });
}

export async function touchPage(pageId: string) {
  const now = Date.now();
  const page = await db.pages.get(pageId);
  if (!page) return;
  await db.pages.update(pageId, { updatedAt: now });
  await db.notebooks.update(page.notebookId, { updatedAt: now });
}

export async function addImageAsset(blob: Blob) {
  const bmp = await createImageBitmap(blob);
  const asset = { id: uid(), blob, width: bmp.width, height: bmp.height };
  bmp.close();
  await db.assets.add(asset);
  return asset;
}
