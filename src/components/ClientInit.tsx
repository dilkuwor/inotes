'use client';

import { useEffect } from 'react';
import { useSettings } from '@/lib/settings';
import { startSync } from '@/lib/sync';
import { purgeTrash } from '@/lib/repo';

/** Applies the theme, registers the offline service worker and starts sync. */
export default function ClientInit() {
  const { theme, design } = useSettings();

  useEffect(() => {
    document.documentElement.dataset.design = design;
  }, [design]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && mq.matches));
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker failed', err));
    }
    // Ask the browser not to evict our IndexedDB data under storage pressure.
    navigator.storage?.persist?.().catch(() => {});
    startSync();
    // Trash keeps things for 30 days.
    purgeTrash().catch((err) => console.warn('iNotes: purge failed', err));
  }, []);

  return null;
}
