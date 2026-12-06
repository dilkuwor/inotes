'use client';

import { db } from './db';
import { canvasToBlob, renderPageCanvas } from './files';
import { getSettings, setSettings } from './settings';
import { getSyncState } from './sync';
import type { AIImage, AIRequest } from './aiTypes';

export class AIUnavailable extends Error {}

const blobToBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((r.result as string).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

export async function canvasToAIImage(c: HTMLCanvasElement): Promise<AIImage> {
  return { data: await blobToBase64(await canvasToBlob(c, 'image/jpeg', 0.85)), mediaType: 'image/jpeg' };
}

export const pageImage = async (pageId: string) => canvasToAIImage(await renderPageCanvas(pageId, 1.25));

/** Why AI can't be used right now, or null when it can. */
export function aiBlocker(): string | null {
  const s = getSyncState();
  if (!s.ai) return 'AI isn’t set up on this server.';
  if (!s.user) return 'Sign in to use AI features.';
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'You’re offline.';
  return null;
}

/** Asks once before anything is sent to the AI service. */
export function ensureConsent(): boolean {
  if (getSettings().aiConsent) return true;
  const ok = window.confirm(
    'This sends an image of the page(s) to Anthropic’s Claude to read. Nothing is sent unless you ask. Continue? (You can turn this off in Settings.)',
  );
  if (ok) setSettings({ aiConsent: true });
  return ok;
}

async function call<T>(req: AIRequest): Promise<T> {
  const blocker = aiBlocker();
  if (blocker) throw new AIUnavailable(blocker);
  if (!ensureConsent()) throw new AIUnavailable('Cancelled.');
  const res = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
  const body = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
  if (!res.ok || body.error) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

/** Reads the handwriting on a page and keeps it for search. */
export async function transcribePage(pageId: string) {
  const { text } = await call<{ text: string }>({ action: 'transcribe', images: [await pageImage(pageId)], pageId });
  await db.pageText.put({ pageId, text, updatedAt: Date.now() });
  return text;
}

export async function convertInk(canvas: HTMLCanvasElement) {
  const { text } = await call<{ text: string }>({ action: 'convert', images: [await canvasToAIImage(canvas)] });
  return text;
}

export async function summarizePages(pageIds: string[], title: string) {
  const images = [];
  for (const id of pageIds.slice(0, 20)) images.push(await pageImage(id));
  return (await call<{ summary: string }>({ action: 'summarize', images, title })).summary;
}

export async function makeFlashcards(pageIds: string[], title: string, count = 12) {
  const images = [];
  for (const id of pageIds.slice(0, 20)) images.push(await pageImage(id));
  return (await call<{ cards: { question: string; answer: string }[] }>({ action: 'flashcards', images, title, count })).cards;
}

/** Downloads handwriting text recognised on other devices. */
export async function pullPageText() {
  const res = await fetch('/api/page-text', { cache: 'no-store' });
  if (!res.ok) return;
  const { pages } = (await res.json()) as { pages: { pageId: string; text: string; updatedAt: number }[] };
  if (pages.length) await db.pageText.bulkPut(pages);
}
