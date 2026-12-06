'use client';

import { useEffect, useState } from 'react';
import { signIn, syncNow, useSync } from '@/lib/sync';
import { Dialog } from './Library';

export default function ShareDialog({ notebookId, onClose }: { notebookId: string; onClose: () => void }) {
  const sync = useSync();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!sync.user) return;
    fetch(`/api/share?notebookId=${encodeURIComponent(notebookId)}`)
      .then((r) => r.json())
      .then((b) => setToken(b.token))
      .catch(() => setErr('Could not load the link. Are you online?'));
  }, [notebookId, sync.user]);

  const url = token ? `${window.location.origin}/share/${token}` : '';

  const act = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    setErr('');
    try {
      if (method === 'POST') await syncNow();
      const r = await fetch('/api/share', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notebookId }) });
      if (!r.ok) throw new Error();
      setToken(method === 'POST' ? (await r.json()).token : null);
    } catch {
      setErr('That didn’t work. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Share read-only link" onClose={onClose}>
      {!sync.user ? (
        <div>
          <p className="mb-4">Sharing needs your notes in the cloud. Sign in first; the notebook syncs and you get a link.</p>
          <button className="rounded-lg bg-blue-600 text-white font-semibold px-4 py-2" onClick={signIn}>
            Sign in with Google
          </button>
        </div>
      ) : token === undefined ? (
        <p className="text-slate-500">{err || 'Loading…'}</p>
      ) : token ? (
        <div className="space-y-3">
          <p>Anyone with this link can view this notebook (not edit it). It shows the latest synced version.</p>
          <div className="flex gap-2">
            <input readOnly value={url} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 rounded-lg ring-1 ring-black/10 dark:ring-white/20 bg-transparent px-3 py-2 text-xs" />
            <button
              className="rounded-lg bg-blue-600 text-white font-semibold px-3"
              onClick={async () => {
                await navigator.clipboard?.writeText(url);
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <button className="text-red-600 text-sm" disabled={busy} onClick={() => act('DELETE')}>
            Stop sharing (the link stops working)
          </button>
          {err && <p className="text-red-600">{err}</p>}
        </div>
      ) : (
        <div className="space-y-3">
          <p>Create a link that lets anyone view this notebook. You can turn it off any time.</p>
          <button className="rounded-lg bg-blue-600 text-white font-semibold px-4 py-2" disabled={busy} onClick={() => act('POST')}>
            {busy ? 'Creating…' : 'Create link'}
          </button>
          {err && <p className="text-red-600">{err}</p>}
        </div>
      )}
    </Dialog>
  );
}
