'use client';

import { useSyncExternalStore } from 'react';
import { liveQuery } from 'dexie';
import { db, markRemote, type Asset } from './db';
import { SYNC_TABLES, type PullResponse, type SyncRecord, type SyncTable } from './syncTypes';

export interface Account {
  id: string;
  email: string;
  name: string;
  picture: string;
}

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'error';

interface State {
  /** Server has sign-in configured. */
  configured: boolean;
  /** Server has an AI key configured. */
  ai: boolean;
  user: Account | null;
  status: SyncStatus;
  pending: number;
  lastSync: number;
  error: string;
  checked: boolean;
}

const KEY = 'inotes.sync';
const PUSH_BATCH = 200;
const listeners = new Set<() => void>();
const remoteListeners = new Set<(pageIds: Set<string>) => void>();
let state: State = { configured: false, ai: false, user: null, status: 'off', pending: 0, lastSync: 0, error: '', checked: false };

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

interface Stored {
  userId?: string;
  cursor?: number;
  lastSync?: number;
}
const stored = (): Stored => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};
const store = (patch: Stored) => localStorage.setItem(KEY, JSON.stringify({ ...stored(), ...patch }));

export function useSync(): State {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => state,
    () => state,
  );
}

export const getSyncState = () => state;

/** Called with the ids of pages whose ink or items changed because of a pull. */
export function onRemoteChange(fn: (pageIds: Set<string>) => void) {
  remoteListeners.add(fn);
  return () => {
    remoteListeners.delete(fn);
  };
}

// ---------- account ----------

export async function refreshAccount() {
  try {
    const res = await fetch('/api/me', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const me = (await res.json()) as { configured: boolean; user: Account | null; ai: boolean };
    set({ configured: me.configured, user: me.user, ai: me.ai, checked: true, status: !me.user ? 'off' : state.status === 'off' ? 'idle' : state.status });
    if (me.user) await onSignedIn(me.user);
  } catch {
    // Offline: keep whatever we knew.
    set({ checked: true, status: state.user ? 'offline' : state.status });
  }
}

export function signIn() {
  window.location.href = '/api/auth/google';
}

/** Signs out; with `wipe`, also removes all notes from this device. */
export async function signOut(wipe: boolean) {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem(KEY);
  set({ user: null, status: 'off', pending: 0 });
  if (wipe) {
    await db.delete();
    window.location.href = '/';
  }
}

/** First sign-in on this device (or a different account): queue every local record for upload. */
async function onSignedIn(user: Account) {
  const s = stored();
  if (s.userId === user.id) return;
  await db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t)), db.changes], async () => {
    for (const tbl of SYNC_TABLES) {
      const ids = (await db.table(tbl).toCollection().primaryKeys()) as string[];
      // t = 1: on the server, anything that already exists there wins over these.
      await db.changes.bulkPut(ids.map((id) => ({ key: `${tbl}/${id}`, tbl, id, t: 1 })));
    }
  });
  store({ userId: user.id, cursor: 0, lastSync: 0 });
}

// ---------- push / pull ----------

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (res.status === 401) {
    set({ user: null, status: 'off' });
    throw new Error('Signed out');
  }
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

async function uploadAsset(a: Asset) {
  if (!a.blob) return;
  await api(`/api/assets/${encodeURIComponent(a.id)}`, {
    method: 'PUT',
    body: a.blob,
    headers: { 'Content-Type': a.blob.type || a.type || 'application/octet-stream' },
  });
}

async function push() {
  for (;;) {
    const batch = await db.changes.limit(PUSH_BATCH).toArray();
    if (!batch.length) return;
    const records: SyncRecord[] = [];
    for (const c of batch) {
      const row = await db.table(c.tbl).get(c.id);
      if (c.tbl === 'assets' && row) {
        await uploadAsset(row as Asset);
        const { blob, ...meta } = row as Asset;
        records.push({ tbl: c.tbl as SyncTable, id: c.id, t: c.t, deleted: false, data: { ...meta, type: blob?.type || meta.type } });
      } else {
        records.push({ tbl: c.tbl as SyncTable, id: c.id, t: c.t, deleted: !row, data: row ?? null });
      }
    }
    await api('/api/sync/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ records }) });
    // Only clear changes that were not edited again while we were uploading.
    await db.transaction('rw', db.changes, async () => {
      for (const c of batch) {
        const now = await db.changes.get(c.key);
        if (now && now.t === c.t) await db.changes.delete(c.key);
      }
    });
    await countPending();
  }
}

async function pull() {
  let cursor = stored().cursor ?? 0;
  const touchedPages = new Set<string>();
  const missingBlobs: string[] = [];
  for (;;) {
    const res = await api<PullResponse>(`/api/sync/pull?cursor=${cursor}`, { cache: 'no-store' });
    if (res.records.length) {
      await applyRemote(res.records, touchedPages, missingBlobs);
    }
    cursor = res.cursor;
    store({ cursor });
    if (!res.more) break;
  }
  if (touchedPages.size) remoteListeners.forEach((l) => l(touchedPages));
  for (const id of missingBlobs) await downloadAsset(id).catch((err) => console.warn('iNotes: asset download failed', id, err));
  if (missingBlobs.length) window.dispatchEvent(new Event('inotes-assets'));
}

export async function applyRemote(records: SyncRecord[], touchedPages = new Set<string>(), missingBlobs: string[] = []) {
  const tables = [...SYNC_TABLES.map((t) => db.table(t)), db.changes];
  await db.transaction('rw', tables, async (tx) => {
    markRemote(tx.idbtrans);
    for (const r of records) {
      if (!SYNC_TABLES.includes(r.tbl)) continue;
      const key = `${r.tbl}/${r.id}`;
      const local = await db.changes.get(key);
      // A newer local edit wins; it will be pushed next.
      if (local && local.t > r.t) continue;
      if (local) await db.changes.delete(key);
      const table = db.table(r.tbl);
      if (r.tbl === 'strokes' || r.tbl === 'items') {
        const old = await table.get(r.id);
        if (old) touchedPages.add(old.pageId);
        if (r.data) touchedPages.add((r.data as { pageId: string }).pageId);
      }
      if (r.deleted || !r.data) {
        await table.delete(r.id);
      } else if (r.tbl === 'assets') {
        const have = (await db.assets.get(r.id)) as Asset | undefined;
        await db.assets.put({ ...(r.data as unknown as Asset), blob: have?.blob });
        if (!have?.blob) missingBlobs.push(r.id);
      } else {
        await table.put(r.data);
      }
    }
  });
}

async function downloadAsset(id: string) {
  const res = await fetch(`/api/assets/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  await db.transaction('rw', db.assets, async (tx) => {
    markRemote(tx.idbtrans);
    await db.assets.update(id, { blob });
  });
}

async function countPending() {
  set({ pending: await db.changes.count() });
}

let running: Promise<void> | null = null;
let pageTextPulled = false;
let again = false;

/** Push local changes, then pull remote ones. Safe to call often. */
export function syncNow(): Promise<void> {
  if (!state.user) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        set({ status: 'offline' });
        return;
      }
      set({ status: 'syncing', error: '' });
      try {
        await push();
        await pull();
        if (!pageTextPulled) {
          pageTextPulled = true;
          import('./ai').then((m) => m.pullPageText()).catch(() => {});
        }
        const lastSync = Date.now();
        store({ lastSync });
        set({ status: 'idle', lastSync });
      } catch (err) {
        console.warn('iNotes: sync failed', err);
        if (!state.user) return;
        set({ status: navigator.onLine ? 'error' : 'offline', error: err instanceof Error ? err.message : String(err) });
        return;
      }
    } while (again);
  })().finally(() => {
    running = null;
    countPending();
  });
  return running;
}

let started = false;

/** Starts background sync (once per page load). */
export function startSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  set({ lastSync: stored().lastSync ?? 0 });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = (ms = 2500) => {
    clearTimeout(timer);
    timer = setTimeout(() => syncNow(), ms);
  };
  refreshAccount().then(() => syncNow());
  liveQuery(() => db.changes.count()).subscribe({
    next: (n) => {
      set({ pending: n });
      if (n && state.user) soon();
    },
    error: () => {},
  });
  window.addEventListener('online', () => refreshAccount().then(() => syncNow()));
  window.addEventListener('offline', () => state.user && set({ status: 'offline' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') soon(300);
    else if (state.pending) syncNow();
  });
  setInterval(() => document.visibilityState === 'visible' && syncNow(), 30_000);
}
