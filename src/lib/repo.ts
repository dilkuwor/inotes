import { db, uid, type Folder, type Item, type Notebook, type Page, type SectionMark, type Template } from './db';
import { markerHandOff, nextSectionColor, orderForMoveSection, orderForMoveToSection } from './sections';

export const COVER_COLORS = ['#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#475569'];
export const TRASH_DAYS = 30;
const DAY = 86_400_000;

const ALL = () => [db.notebooks, db.pages, db.strokes, db.items, db.assets, db.folders, db.pageText];

export async function createNotebook(
  title = 'Untitled notebook',
  template: Template = 'lined',
  opts: { folderId?: string; kind?: Notebook['kind'] } = {},
) {
  const now = Date.now();
  const nb: Notebook = {
    id: uid(),
    title,
    color: COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)],
    favorite: false,
    createdAt: now,
    updatedAt: now,
    ...(opts.folderId ? { folderId: opts.folderId } : {}),
    ...(opts.kind === 'canvas' ? { kind: 'canvas' as const } : {}),
  };
  const pageId = uid();
  await db.transaction('rw', db.notebooks, db.pages, async () => {
    await db.notebooks.add(nb);
    await db.pages.add({ id: pageId, notebookId: nb.id, order: 0, template, updatedAt: now });
  });
  return { notebookId: nb.id, pageId };
}

/** Pages of a notebook in order (pages in the trash are left out unless asked for). */
export async function getPages(notebookId: string, withTrashed = false) {
  const pages = await db.pages.where('notebookId').equals(notebookId).toArray();
  return pages.filter((p) => withTrashed || !p.deletedAt).sort((a, b) => a.order - b.order);
}

export async function addPage(notebookId: string, template: Template, backgroundId?: string, after?: string) {
  const pages = await getPages(notebookId, true);
  const id = uid();
  const now = Date.now();
  await db.transaction('rw', db.pages, db.notebooks, async () => {
    let order = (pages.at(-1)?.order ?? -1) + 1;
    if (after) {
      const i = pages.findIndex((p) => p.id === after);
      if (i >= 0 && i < pages.length - 1) {
        order = pages[i].order + 1;
        // Make room after `after`.
        for (const p of pages.slice(i + 1)) await db.pages.update(p.id, { order: p.order + 1 });
      }
    }
    const prev = after ? pages.find((p) => p.id === after) : pages.at(-1);
    await db.pages.add({ id, notebookId, order, template, backgroundId, updatedAt: now, ...(prev?.lineGap ? { lineGap: prev.lineGap } : {}) });
    await db.notebooks.update(notebookId, { updatedAt: now });
  });
  return id;
}

// ---------- trash ----------

export const trashPage = (pageId: string) => trashPages([pageId]);

/** Moves pages to the trash. A section's marker passes to the next page left in that section. */
export async function trashPages(ids: string[]) {
  const now = Date.now();
  await db.transaction('rw', db.pages, db.notebooks, async () => {
    for (const id of ids) {
      const page = await db.pages.get(id);
      if (!page || page.deletedAt) continue;
      await handOffMarker(page);
      await db.pages.update(id, { deletedAt: now, updatedAt: now });
      await db.notebooks.update(page.notebookId, { updatedAt: now });
    }
  });
}

/** Before `page` leaves its notebook's page list, give its section marker to the next page. */
async function handOffMarker(page: Page) {
  if (!page.section) return;
  const h = markerHandOff(await getPages(page.notebookId), page.id);
  if (h) await db.pages.update(h.to, { section: h.mark, updatedAt: Date.now() });
}

export async function restorePage(pageId: string) {
  const page = await db.pages.get(pageId);
  if (!page) return;
  const now = Date.now();
  await db.transaction('rw', db.pages, db.notebooks, async () => {
    await db.pages.update(pageId, { deletedAt: undefined, updatedAt: now });
    // Restoring a page out of a trashed notebook restores the notebook too.
    await db.notebooks.update(page.notebookId, { deletedAt: undefined, updatedAt: now });
  });
}

export const trashNotebook = (id: string) => db.notebooks.update(id, { deletedAt: Date.now() });
export const trashNotebooks = (ids: string[]) => db.notebooks.where('id').anyOf(ids).modify({ deletedAt: Date.now() });
export const restoreNotebook = (id: string) => db.notebooks.update(id, { deletedAt: undefined, updatedAt: Date.now() });

/** Permanently deletes a page with its ink, items and images. */
export async function deletePageForever(pageId: string) {
  await db.transaction('rw', ALL(), async () => {
    const page = await db.pages.get(pageId);
    if (!page) return;
    const items = await db.items.where('pageId').equals(pageId).toArray();
    const assetIds = items.filter((i) => i.type === 'image').map((i) => i.data);
    if (page.backgroundId) assetIds.push(page.backgroundId);
    await db.assets.bulkDelete(assetIds);
    await db.items.where('pageId').equals(pageId).delete();
    await db.strokes.where('pageId').equals(pageId).delete();
    await db.pages.delete(pageId);
    await db.pageText.delete(pageId);
  });
}

export async function deleteNotebookForever(notebookId: string) {
  await db.transaction('rw', ALL(), async () => {
    for (const p of await getPages(notebookId, true)) await deletePageForever(p.id);
    await db.notebooks.delete(notebookId);
  });
}

/** Empties trash entries older than 30 days (or all of them with `all`). */
export async function purgeTrash(all = false) {
  const cutoff = all ? Infinity : Date.now() - TRASH_DAYS * DAY;
  const notebooks = await db.notebooks.filter((n) => !!n.deletedAt && n.deletedAt < cutoff).toArray();
  for (const n of notebooks) await deleteNotebookForever(n.id);
  const pages = await db.pages.filter((p) => !!p.deletedAt && p.deletedAt < cutoff).toArray();
  for (const p of pages) await deletePageForever(p.id);
}

// ---------- copy / move / reorder ----------

export async function copyAsset(id: string) {
  const a = await db.assets.get(id);
  if (!a) return id;
  const copy = { ...a, id: uid() };
  await db.assets.add(copy);
  return copy.id;
}

/** Copies a page (ink, text, images) into `notebookId`, right after the source when it is the same notebook. */
export async function duplicatePage(pageId: string, notebookId?: string, keepSection = false) {
  const src = await db.pages.get(pageId);
  if (!src) return null;
  const target = notebookId ?? src.notebookId;
  let newId = '';
  await db.transaction('rw', ALL(), async () => {
    newId = await addPage(target, src.template, src.backgroundId && (await copyAsset(src.backgroundId)), target === src.notebookId ? pageId : undefined);
    const extra: Partial<Page> = {};
    if (src.lineGap) extra.lineGap = src.lineGap;
    if (src.height) extra.height = src.height;
    if (src.tags) extra.tags = src.tags;
    if (keepSection && src.section) extra.section = src.section;
    if (Object.keys(extra).length) await db.pages.update(newId, extra);
    const strokes = await db.strokes.where('pageId').equals(pageId).toArray();
    await db.strokes.bulkAdd(strokes.map((s) => ({ ...s, id: uid(), pageId: newId })));
    const items = await db.items.where('pageId').equals(pageId).toArray();
    const copies: Item[] = [];
    for (const it of items) copies.push({ ...it, id: uid(), pageId: newId, data: it.type === 'image' ? await copyAsset(it.data) : it.data });
    await db.items.bulkAdd(copies);
  });
  return newId;
}

export async function duplicateNotebook(notebookId: string) {
  const src = await db.notebooks.get(notebookId);
  if (!src) return null;
  const now = Date.now();
  const id = uid();
  await db.transaction('rw', ALL(), async () => {
    await db.notebooks.add({ ...src, id, title: `${src.title} copy`, favorite: false, createdAt: now, updatedAt: now, order: undefined });
    for (const p of await getPages(notebookId)) await duplicatePage(p.id, id, true);
  });
  return id;
}

export const movePage = (pageId: string, notebookId: string) => movePages([pageId], notebookId);

/** Moves pages to the end of another notebook (section markers stay behind). */
export async function movePages(ids: string[], notebookId: string) {
  for (const pageId of ids) await moveOnePage(pageId, notebookId);
}

async function moveOnePage(pageId: string, notebookId: string) {
  const page = await db.pages.get(pageId);
  if (!page || page.notebookId === notebookId) return;
  const now = Date.now();
  await db.transaction('rw', db.pages, db.notebooks, async () => {
    const order = ((await getPages(notebookId, true)).at(-1)?.order ?? -1) + 1;
    await handOffMarker(page);
    await db.pages.update(pageId, { notebookId, order, updatedAt: now, section: undefined });
    await db.notebooks.update(notebookId, { updatedAt: now });
    await db.notebooks.update(page.notebookId, { updatedAt: now });
  });
}

/** Saves a new page order (ids in display order). */
export async function reorderPages(ids: string[]) {
  await db.transaction('rw', db.pages, async () => {
    for (let i = 0; i < ids.length; i++) {
      const p = await db.pages.get(ids[i]);
      if (p && p.order !== i) await db.pages.update(ids[i], { order: i });
    }
  });
}

// ---------- sections ----------

export async function startSection(pageId: string, name: string, color?: string) {
  const page = await db.pages.get(pageId);
  if (!page) return;
  const pages = await getPages(page.notebookId);
  await db.pages.update(pageId, { section: { name: name.trim() || 'Section', color: color ?? nextSectionColor(pages) }, updatedAt: Date.now() });
}

export async function updateSection(pageId: string, patch: Partial<SectionMark>) {
  const page = await db.pages.get(pageId);
  if (!page?.section) return;
  const section = { ...page.section, ...patch };
  section.name = section.name.trim() || 'Section';
  await db.pages.update(pageId, { section, updatedAt: Date.now() });
}

/** Removes a section; its pages join the section before it. */
export const removeSection = (pageId: string) => db.pages.update(pageId, { section: undefined, updatedAt: Date.now() });

export async function movePagesToSection(notebookId: string, ids: string[], startId: string | undefined) {
  await reorderPages(orderForMoveToSection(await getPages(notebookId), ids, startId));
}

export async function moveSection(notebookId: string, startId: string, dir: -1 | 1) {
  await reorderPages(orderForMoveSection(await getPages(notebookId), startId, dir));
}

/**
 * Saves a new order after the user dragged one page. A dragged page that starts a section leaves
 * its marker behind on the next page, so section headers stay where they were.
 */
export async function reorderAfterDrag(notebookId: string, ids: string[], movedId: string) {
  await db.transaction('rw', db.pages, async () => {
    const page = await db.pages.get(movedId);
    if (page?.section) {
      const h = markerHandOff(await getPages(notebookId), movedId);
      if (h) {
        await db.pages.update(h.to, { section: h.mark, updatedAt: Date.now() });
        await db.pages.update(movedId, { section: undefined, updatedAt: Date.now() });
      }
    }
    await reorderPages(ids);
  });
}

/** Adds a blank page at the end that starts a new section. */
export async function addSection(notebookId: string, name: string, template: Template) {
  const id = await addPage(notebookId, template);
  await startSection(id, name);
  return id;
}

export async function reorderNotebooks(ids: string[]) {
  await db.transaction('rw', db.notebooks, async () => {
    for (let i = 0; i < ids.length; i++) await db.notebooks.update(ids[i], { order: i });
  });
}

// ---------- folders & tags ----------

export async function createFolder(name: string, parentId?: string, color?: string) {
  const now = Date.now();
  const n = await db.folders.count();
  const f: Folder = {
    id: uid(),
    name: name.trim() || 'New subject',
    color: color ?? COVER_COLORS[n % COVER_COLORS.length],
    order: n,
    createdAt: now,
    updatedAt: now,
    ...(parentId ? { parentId } : {}),
  };
  await db.folders.add(f);
  return f.id;
}

export const renameFolder = (id: string, name: string) => db.folders.update(id, { name: name.trim() || 'Subject', updatedAt: Date.now() });
export const setFolderColor = (id: string, color: string) => db.folders.update(id, { color, updatedAt: Date.now() });

/** Deletes a folder; its notebooks and subfolders move up to its parent. */
export async function deleteFolder(id: string) {
  await db.transaction('rw', db.folders, db.notebooks, async () => {
    const f = await db.folders.get(id);
    if (!f) return;
    const parent = f.parentId;
    await db.notebooks.where('folderId').equals(id).modify((n) => {
      if (parent) n.folderId = parent;
      else delete n.folderId;
    });
    await db.folders.where('parentId').equals(id).modify((c) => {
      if (parent) c.parentId = parent;
      else delete c.parentId;
    });
    await db.folders.delete(id);
  });
}

/** Moves a notebook into a folder (undefined = top level). */
export const moveNotebook = (id: string, folderId?: string) => moveNotebooks([id], folderId);

export const moveNotebooks = (ids: string[], folderId?: string) =>
  db.notebooks.where('id').anyOf(ids).modify((n) => {
    if (folderId) n.folderId = folderId;
    else delete n.folderId;
  });

/** True if `folderId` is `ancestorId` or inside it (stops folder cycles). */
export function isInside(folders: Folder[], folderId: string | undefined, ancestorId: string) {
  const byId = new Map(folders.map((f) => [f.id, f]));
  for (let id = folderId, guard = 0; id && guard < 100; id = byId.get(id)?.parentId, guard++) if (id === ancestorId) return true;
  return false;
}

export const normalizeTag = (t: string) => t.trim().replace(/^#/, '').toLowerCase().slice(0, 40);

export async function setNotebookTags(id: string, tags: string[]) {
  await db.notebooks.update(id, { tags: [...new Set(tags.map(normalizeTag).filter(Boolean))] });
}

/** Adds tags to several notebooks, keeping the tags they already have. */
export async function addNotebookTags(ids: string[], tags: string[]) {
  const add = tags.map(normalizeTag).filter(Boolean);
  await db.notebooks.where('id').anyOf(ids).modify((n) => {
    n.tags = [...new Set([...(n.tags ?? []), ...add])];
  });
}

export async function addPageTags(ids: string[], tags: string[]) {
  const add = tags.map(normalizeTag).filter(Boolean);
  await db.pages.where('id').anyOf(ids).modify((p) => {
    p.tags = [...new Set([...(p.tags ?? []), ...add])];
  });
}

export const setFavorite = (ids: string[], favorite: boolean) => db.notebooks.where('id').anyOf(ids).modify({ favorite });

export async function setPageTags(id: string, tags: string[]) {
  await db.pages.update(id, { tags: [...new Set(tags.map(normalizeTag).filter(Boolean))] });
}

// ---------- misc ----------

export async function touchPage(pageId: string) {
  const now = Date.now();
  const page = await db.pages.get(pageId);
  if (!page) return;
  await db.pages.update(pageId, { updatedAt: now });
  await db.notebooks.update(page.notebookId, { updatedAt: now });
}

export async function addImageAsset(blob: Blob) {
  const bmp = await createImageBitmap(blob);
  const asset = { id: uid(), blob, width: bmp.width, height: bmp.height, type: blob.type };
  bmp.close();
  await db.assets.add(asset);
  return asset;
}
