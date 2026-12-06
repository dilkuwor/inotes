'use client';

import { useEffect } from 'react';

const DEFAULT_ACCENT = '#7c3aed';

/** Sets the color the "Vivid" design tints the app with (e.g. the current subject's color). */
export function useAccent(color?: string) {
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', color || DEFAULT_ACCENT);
  }, [color]);
}
