import { db } from './db';
import { PAGE_W, drawImageItem, drawPaper, drawStroke, drawTextItem, pageH, pageW } from './ink';
import type { Item, Page, Stroke } from './db';
import { addImageAsset, addPage, createNotebook, getPages } from './repo';
import { setSettings } from './settings';

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim() || 'note';

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/png', quality?: number) {
  return new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))), type, quality),
  );
}

async function assetBitmap(id?: string) {
  if (!id) return null;
  const a = await db.assets.get(id);
  return a?.blob ? createImageBitmap(a.blob) : null;
}

type Bmp = ImageBitmap | null | undefined;

/** Paints a page from plain data; `bitmap` loads background / image assets. */
export async function paintPage(
  ctx: CanvasRenderingContext2D,
  page: Page,
  strokes: Stroke[],
  items: Item[],
  bitmap: (id: string) => Promise<Bmp> | Bmp,
) {
  const bg = page.backgroundId ? await bitmap(page.backgroundId) : null;
  drawPaper(ctx, page.template, bg, { w: pageW(page), h: pageH(page), gap: page.lineGap });
  for (const it of [...items].sort((a, b) => a.z - b.z)) {
    if (it.type !== 'image') continue;
    const bmp = await bitmap(it.data);
    if (bmp) drawImageItem(ctx, it, bmp);
  }
  for (const s of [...strokes].sort((a, b) => a.z - b.z)) drawStroke(ctx, s);
  for (const it of items) if (it.type === 'text') drawTextItem(ctx, it);
}

/** Render a full page (paper, images, ink, text) into a new canvas. */
export async function renderPageCanvas(pageId: string, scale: number) {
  const c = document.createElement('canvas');
  const page = await db.pages.get(pageId);
  c.width = Math.round((page ? pageW(page) : PAGE_W) * scale);
  c.height = Math.round((page ? pageH(page) : PAGE_W) * scale);
  if (!page) return c;
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  const strokes = await db.strokes.where('pageId').equals(pageId).toArray();
  const items = await db.items.where('pageId').equals(pageId).toArray();
  const opened: ImageBitmap[] = [];
  await paintPage(ctx, page, strokes, items, async (id) => {
    const b = await assetBitmap(id);
    if (b) opened.push(b);
    return b;
  });
  opened.forEach((b) => b.close());
  return c;
}

export async function exportPagePNG(pageId: string, name: string) {
  const c = await renderPageCanvas(pageId, 2);
  download(await canvasToBlob(c), `${safeName(name)}.png`);
}

export async function exportNotebookPDF(notebookId: string) {
  const { PDFDocument } = await import('pdf-lib');
  const nb = await db.notebooks.get(notebookId);
  const pdf = await PDFDocument.create();
  for (const p of await getPages(notebookId)) {
    // A4 width in points for portrait pages; landscape pages keep their proportions.
    const W = (595.28 * pageW(p)) / PAGE_W;
    const H = (W * pageH(p)) / pageW(p);
    const c = await renderPageCanvas(p.id, 2);
    const jpg = await pdf.embedJpg(await (await canvasToBlob(c, 'image/jpeg', 0.9)).arrayBuffer());
    pdf.addPage([W, H]).drawImage(jpg, { x: 0, y: 0, width: W, height: H });
  }
  const bytes = await pdf.save();
  download(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${safeName(nb?.title ?? 'notebook')}.pdf`);
}

/** Import every page of a PDF as a new note page with the PDF page as background. */
export async function importPdf(
  notebookId: string,
  file: File,
  onProgress?: (done: number, total: number) => void,
  /** Put the first PDF page on this existing (empty) page instead of adding one. */
  firstPageId?: string,
) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await task.promise;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (PAGE_W * 2) / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const params = { canvasContext: canvas.getContext('2d')!, canvas, viewport };
    await page.render(params as Parameters<typeof page.render>[0]).promise;
    const asset = await addImageAsset(await canvasToBlob(canvas, 'image/jpeg', 0.85));
    if (i === 1 && firstPageId) await db.pages.update(firstPageId, { template: 'blank', backgroundId: asset.id, updatedAt: Date.now() });
    else await addPage(notebookId, 'blank', asset.id);
    page.cleanup();
    onProgress?.(i, pdf.numPages);
  }
  await task.destroy();
}

/** A photo, shrunk so a 12-megapixel camera shot doesn't bloat the notebook. */
async function photoBlob(file: File) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, (PAGE_W * 2) / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return canvasToBlob(c, 'image/jpeg', 0.85);
}

/**
 * New notebook from files: each PDF page and each photo becomes a page you can write on.
 * Returns the new notebook's first page.
 */
export async function importAsNotebook(files: File[], opts: { title?: string; folderId?: string } = {}, onProgress?: (msg: string) => void) {
  const title = opts.title ?? files[0].name.replace(/\.[^.]+$/, '');
  const { notebookId, pageId } = await createNotebook(title || 'Imported', 'blank', { folderId: opts.folderId });
  let first: string | undefined = pageId;
  for (const [n, f] of files.entries()) {
    const tag = files.length > 1 ? ` (${n + 1}/${files.length})` : '';
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
      await importPdf(notebookId, f, (done, total) => onProgress?.(`Importing PDF${tag}… ${done}/${total}`), first);
    } else {
      onProgress?.(`Importing image${tag}…`);
      const asset = await addImageAsset(await photoBlob(f));
      if (first) await db.pages.update(first, { template: 'blank', backgroundId: asset.id, updatedAt: Date.now() });
      else await addPage(notebookId, 'blank', asset.id);
    }
    first = undefined;
  }
  return { notebookId, pageId };
}

// ---------- Backup ----------

const blobToDataURL = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

export async function exportBackup() {
  const [notebooks, pages, strokes, items, assets] = await Promise.all([
    db.notebooks.toArray(),
    db.pages.toArray(),
    db.strokes.toArray(),
    db.items.toArray(),
    db.assets.toArray(),
  ]);
  const assetsJson = await Promise.all(assets.map(async (a) => ({ ...a, blob: a.blob ? await blobToDataURL(a.blob) : undefined })));
  const folders = await db.folders.toArray();
  const data = { app: 'inotes', version: 2, exportedAt: Date.now(), folders, notebooks, pages, strokes, items, assets: assetsJson };
  const date = new Date().toISOString().slice(0, 10);
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `inotes-backup-${date}.json`);
  setSettings({ lastBackupAt: Date.now() });
}

/** Merge a backup into the current library (records with the same id are overwritten). */
export async function importBackup(file: File) {
  const data = JSON.parse(await file.text());
  if (data?.app !== 'inotes') throw new Error('This file is not an iNotes backup.');
  const assets = await Promise.all(
    (data.assets ?? []).map(async (a: { blob?: string }) => ({ ...a, blob: a.blob ? await (await fetch(a.blob)).blob() : undefined })),
  );
  await db.transaction('rw', [db.folders, db.notebooks, db.pages, db.strokes, db.items, db.assets], async () => {
    await db.folders.bulkPut(data.folders ?? []);
    await db.notebooks.bulkPut(data.notebooks ?? []);
    await db.pages.bulkPut(data.pages ?? []);
    await db.strokes.bulkPut(data.strokes ?? []);
    await db.items.bulkPut(data.items ?? []);
    await db.assets.bulkPut(assets);
  });
}
