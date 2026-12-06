import { db } from './db';
import { PAGE_H, PAGE_W, drawPaper, drawStroke, drawTextItem } from './ink';
import { addImageAsset, addPage, getPages } from './repo';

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
  return a ? createImageBitmap(a.blob) : null;
}

/** Render a full page (paper, images, ink, text) into a new canvas. */
export async function renderPageCanvas(pageId: string, scale: number) {
  const c = document.createElement('canvas');
  c.width = Math.round(PAGE_W * scale);
  c.height = Math.round(PAGE_H * scale);
  const ctx = c.getContext('2d')!;
  const page = await db.pages.get(pageId);
  if (!page) return c;
  const strokes = (await db.strokes.where('pageId').equals(pageId).toArray()).sort((a, b) => a.z - b.z);
  const items = (await db.items.where('pageId').equals(pageId).toArray()).sort((a, b) => a.z - b.z);

  ctx.scale(scale, scale);
  const bg = await assetBitmap(page.backgroundId);
  drawPaper(ctx, page.template, bg);
  bg?.close();
  for (const it of items) {
    if (it.type !== 'image') continue;
    const bmp = await assetBitmap(it.data);
    if (bmp) {
      ctx.drawImage(bmp, it.x, it.y, it.w, it.h);
      bmp.close();
    }
  }
  for (const s of strokes) drawStroke(ctx, s);
  for (const it of items) if (it.type === 'text') drawTextItem(ctx, it);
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
  const W = 595.28; // A4 width in points
  const H = (W * PAGE_H) / PAGE_W;
  for (const p of await getPages(notebookId)) {
    const c = await renderPageCanvas(p.id, 2);
    const jpg = await pdf.embedJpg(await (await canvasToBlob(c, 'image/jpeg', 0.9)).arrayBuffer());
    pdf.addPage([W, H]).drawImage(jpg, { x: 0, y: 0, width: W, height: H });
  }
  const bytes = await pdf.save();
  download(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${safeName(nb?.title ?? 'notebook')}.pdf`);
}

/** Import every page of a PDF as a new note page with the PDF page as background. */
export async function importPdf(notebookId: string, file: File, onProgress?: (done: number, total: number) => void) {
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
    await addPage(notebookId, 'blank', asset.id);
    page.cleanup();
    onProgress?.(i, pdf.numPages);
  }
  await task.destroy();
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
  const assetsJson = await Promise.all(assets.map(async (a) => ({ ...a, blob: await blobToDataURL(a.blob) })));
  const data = { app: 'inotes', version: 1, exportedAt: Date.now(), notebooks, pages, strokes, items, assets: assetsJson };
  const date = new Date().toISOString().slice(0, 10);
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `inotes-backup-${date}.json`);
}

/** Merge a backup into the current library (records with the same id are overwritten). */
export async function importBackup(file: File) {
  const data = JSON.parse(await file.text());
  if (data?.app !== 'inotes') throw new Error('This file is not an iNotes backup.');
  const assets = await Promise.all(
    (data.assets ?? []).map(async (a: { blob: string }) => ({ ...a, blob: await (await fetch(a.blob)).blob() })),
  );
  await db.transaction('rw', [db.notebooks, db.pages, db.strokes, db.items, db.assets], async () => {
    await db.notebooks.bulkPut(data.notebooks ?? []);
    await db.pages.bulkPut(data.pages ?? []);
    await db.strokes.bulkPut(data.strokes ?? []);
    await db.items.bulkPut(data.items ?? []);
    await db.assets.bulkPut(assets);
  });
}
