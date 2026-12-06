'use client';

import { useEffect, useState } from 'react';
import { signIn, signOut, syncNow, useSync } from '@/lib/sync';
import { exportBackup } from '@/lib/files';
import { setSettings, useSettings } from '@/lib/settings';
import { CloseIcon, CloudIcon, CloudOffIcon, SyncedIcon, SyncIcon } from './icons';

function ago(t: number) {
  if (!t) return 'never';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

export function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Small status pill: synced / syncing / offline / error. */
export function SyncBadge({ compact = false }: { compact?: boolean }) {
  const s = useSync();
  if (!s.user) return null;
  const map = {
    idle: { label: s.pending ? `${s.pending} to sync` : 'Synced', cls: 'text-emerald-600', Icon: CloudIcon },
    syncing: { label: 'Syncing…', cls: 'text-blue-600', Icon: SyncIcon },
    offline: { label: 'Offline', cls: 'text-slate-500', Icon: CloudOffIcon },
    error: { label: 'Sync error', cls: 'text-red-600', Icon: CloudOffIcon },
    off: { label: 'Off', cls: 'text-slate-500', Icon: CloudOffIcon },
  }[s.status];
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${map.cls}`} title={s.error || `Last synced ${ago(s.lastSync)}`}>
      <map.Icon size={16} className={s.status === 'syncing' ? 'animate-spin [animation-duration:1.5s]' : ''} />
      {!compact && map.label}
    </span>
  );
}

const syncLabel = (s: ReturnType<typeof useSync>) =>
  ({ idle: s.pending ? `${s.pending} to sync` : 'Synced', syncing: 'Syncing…', offline: 'Offline', error: 'Sync error', off: 'Sync off' })[s.status];

/** Round status icon: green tick when synced. */
function SyncDot() {
  const s = useSync();
  if (s.status === 'syncing') return <SyncIcon size={22} className="shrink-0 text-blue-600 animate-spin [animation-duration:1.5s]" />;
  if (s.status === 'idle' && !s.pending) return <SyncedIcon size={22} filled className="shrink-0 text-emerald-500" />;
  return <CloudOffIcon size={22} className={`shrink-0 ${s.status === 'error' ? 'text-red-600' : 'text-slate-400'}`} />;
}

function Avatar() {
  const u = useSync().user;
  if (!u) return null;
  return u.picture ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={u.picture} alt="" className="h-7 w-7 shrink-0 rounded-full" referrerPolicy="no-referrer" />
  ) : (
    <span className="h-7 w-7 shrink-0 rounded-full bg-blue-600 text-white grid place-items-center text-sm font-semibold">{(u.name || u.email)[0]?.toUpperCase()}</span>
  );
}

/** Account button with its menu: a compact header button, or a full-width sidebar row. */
export function AccountButton({ variant = 'header' }: { variant?: 'header' | 'row' }) {
  const row = variant === 'row';
  const s = useSync();
  const [open, setOpen] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);

  useEffect(() => {
    if (!open) setConfirmWipe(false);
  }, [open]);

  if (!s.checked || !s.configured) return null;

  if (!s.user) {
    return (
      <button
        className={
          row
            ? 'w-full rounded-lg px-2.5 py-2 text-sm font-medium flex items-center gap-2.5 hover:bg-black/5 dark:hover:bg-white/10'
            : 'h-10 px-3 rounded-xl ring-1 ring-black/10 dark:ring-white/10 bg-white dark:bg-slate-800 text-sm font-medium flex items-center gap-2 active:scale-95'
        }
        onClick={signIn}
        title="Sign in to sync your notes between devices"
      >
        <GoogleLogo />
        {row ? (
          <span className="text-left leading-tight">
            Sign in with Google
            <span className="block text-xs font-normal text-slate-500">Sync notes between devices</span>
          </span>
        ) : (
          'Sign in'
        )}
      </button>
    );
  }

  return (
    <div className="relative">
      <button
        className={
          row
            ? 'w-full rounded-xl px-2.5 py-2 flex items-center gap-3 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10'
            : 'h-10 pl-1.5 pr-3 rounded-xl ring-1 ring-black/10 dark:ring-white/10 bg-white dark:bg-slate-800 flex items-center gap-2'
        }
        onClick={() => setOpen((o) => !o)}
        title={s.user.email}
      >
        {row ? (
          <>
            <SyncDot />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate font-semibold">{syncLabel(s)}</span>
              <span className="block truncate text-xs text-slate-500">Last updated {ago(s.lastSync)}</span>
            </span>
            <Avatar />
          </>
        ) : (
          <>
            <Avatar />
            <SyncBadge compact />
          </>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className={`absolute z-30 w-72 rounded-2xl ${row ? 'left-0 bottom-14' : 'right-0 top-12'} bg-white dark:bg-slate-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10 p-4 text-sm`}>
            <div className="font-semibold truncate">{s.user.name || s.user.email}</div>
            <div className="text-xs text-slate-500 truncate mb-3">{s.user.email}</div>
            <div className="flex items-center justify-between rounded-xl bg-slate-500/10 px-3 py-2 mb-3">
              <span>
                <SyncBadge />
                <span className="block text-xs text-slate-500">Last synced {ago(s.lastSync)}</span>
              </span>
              <button className="text-blue-600 font-medium" onClick={() => syncNow()} disabled={s.status === 'syncing'}>
                Sync now
              </button>
            </div>
            {s.status === 'error' && <p className="text-xs text-red-600 mb-3 break-words">{s.error}</p>}
            {!confirmWipe ? (
              <div className="space-y-1">
                <button className="w-full text-left px-2 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10" onClick={() => signOut(false)}>
                  Sign out
                  <span className="block text-xs text-slate-500">Notes stay on this device</span>
                </button>
                <button className="w-full text-left px-2 py-2 rounded-lg text-red-600 hover:bg-red-500/10" onClick={() => setConfirmWipe(true)}>
                  Sign out and remove notes from this device…
                </button>
              </div>
            ) : (
              <div className="rounded-xl bg-red-500/10 p-3">
                <p className="mb-2">
                  {s.pending
                    ? `${s.pending} change${s.pending === 1 ? ' has' : 's have'} not synced yet and will be lost.`
                    : 'Your notes stay in your account and come back when you sign in again.'}
                </p>
                <div className="flex gap-2 justify-end">
                  <button className="px-3 py-1.5 rounded-lg ring-1 ring-black/10 dark:ring-white/20" onClick={() => setConfirmWipe(false)}>
                    Cancel
                  </button>
                  <button className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium" onClick={() => signOut(true)}>
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const BACKUP_DAYS = 7;
const DAY = 86_400_000;

function useIsStandalone() {
  const [v, setV] = useState<boolean | null>(null);
  useEffect(() => {
    setV(window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
  }, []);
  return v;
}

function useIsIOS() {
  const [v, setV] = useState(false);
  useEffect(() => {
    const ua = navigator.userAgent;
    setV(/iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1));
  }, []);
  return v;
}

/** Reminders that protect notes: back up (when not syncing) and install to the Home Screen on iPad. */
export function SafetyBanners({ hasNotes }: { hasNotes: boolean }) {
  const settings = useSettings();
  const sync = useSync();
  const standalone = useIsStandalone();
  const ios = useIsIOS();
  const [now, setNow] = useState(0);
  useEffect(() => setNow(Date.now()), []);
  const msg = sync.checked && !sync.user && sync.configured ? 'Sign in to keep a copy in the cloud, or export a backup.' : 'Export a backup so you don’t lose them.';

  const needBackup =
    now > 0 &&
    hasNotes &&
    sync.checked &&
    !sync.user &&
    now - settings.lastBackupAt > BACKUP_DAYS * DAY &&
    now - settings.backupSnoozedAt > 3 * DAY;
  const showInstall = ios && standalone === false && !settings.installTipDismissed;

  if (!needBackup && !showInstall) return null;
  const banner = 'flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm mb-4';
  return (
    <div className="mb-6">
      {needBackup && (
        <div className={`${banner} bg-amber-500/10 text-amber-900 dark:text-amber-200`}>
          <span className="mr-auto">
            <b>{settings.lastBackupAt ? `No backup in ${Math.floor((now - settings.lastBackupAt) / DAY)} days.` : 'Your notes are only on this device.'}</b> {msg}
          </span>
          {sync.configured && (
            <button className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 ring-1 ring-black/10 font-medium flex items-center gap-2" onClick={signIn}>
              <GoogleLogo size={16} /> Sign in
            </button>
          )}
          <button className="px-3 py-1.5 rounded-lg bg-amber-500 text-white font-semibold" onClick={() => exportBackup()}>
            Export backup
          </button>
          <button className="p-1.5 rounded-lg hover:bg-black/5" title="Remind me later" onClick={() => setSettings({ backupSnoozedAt: Date.now() })}>
            <CloseIcon size={16} />
          </button>
        </div>
      )}
      {showInstall && (
        <div className={`${banner} bg-blue-500/10 text-blue-900 dark:text-blue-200`}>
          <span className="mr-auto">
            <b>Add iNotes to your Home Screen.</b> Tap <b>Share</b> → <b>Add to Home Screen</b>. It opens full-screen, works offline, and Safari
            won’t clear your notes after a week without visits.
          </span>
          <button className="p-1.5 rounded-lg hover:bg-black/5" title="Dismiss" onClick={() => setSettings({ installTipDismissed: true })}>
            <CloseIcon size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

/** Shows whether the browser has promised not to evict our data. */
export function StoragePersistence() {
  const [state, setState] = useState<{ persisted: boolean | null; usage?: number; quota?: number }>({ persisted: null });
  const check = async () => {
    const persisted = (await navigator.storage?.persisted?.()) ?? false;
    const est = await navigator.storage?.estimate?.();
    setState({ persisted, usage: est?.usage, quota: est?.quota });
  };
  useEffect(() => {
    check();
  }, []);
  const mb = (n?: number) => (n === undefined ? '?' : n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${(n / 1e6).toFixed(1)} MB`);
  return (
    <div className="flex flex-wrap items-center gap-2 py-3">
      <span className="mr-auto">
        Storage
        <span className="block text-xs text-slate-500">
          {state.persisted === null
            ? 'Checking…'
            : state.persisted
              ? 'Persistent: the browser will not clear your notes to free up space.'
              : 'Not persistent: the browser may clear notes when space is low or after a week unused (Safari). Add to Home Screen or sign in.'}{' '}
          Using {mb(state.usage)} of {mb(state.quota)}.
        </span>
      </span>
      {state.persisted === false && (
        <button
          className="rounded-lg ring-1 ring-black/10 dark:ring-white/20 px-3 py-1.5"
          onClick={async () => {
            await navigator.storage?.persist?.();
            check();
          }}
        >
          Ask again
        </button>
      )}
    </div>
  );
}

/** Toast after returning from Google. */
export function SignInResult() {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('signin');
    if (!p) return;
    setMsg(p === 'ok' ? 'Signed in. Your notes are syncing.' : p === 'cancelled' ? 'Sign-in cancelled.' : 'Sign-in failed. Please try again.');
    window.history.replaceState(null, '', window.location.pathname);
    const t = setTimeout(() => setMsg(''), 5000);
    return () => clearTimeout(t);
  }, []);
  if (!msg) return null;
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-slate-900 text-white text-sm px-4 py-2.5 shadow-xl">{msg}</div>
  );
}
