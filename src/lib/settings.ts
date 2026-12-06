'use client';

import { useSyncExternalStore } from 'react';
import type { InkTool } from './db';

export interface Ink {
  color: string;
  width: number;
}

export interface Favorite extends Ink {
  tool: InkTool;
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  /** Let a single finger draw (for people without an Apple Pencil). */
  fingerDraw: boolean;
  /** Show the page thumbnail sidebar in the editor. */
  sidebar: boolean;
  pen: Ink;
  highlighter: Ink;
  favorites: Favorite[];
}

export const PEN_WIDTHS = [1, 1.6, 2.6];
export const HL_WIDTHS = [2, 3.3, 5];
export const PEN_COLORS = [
  '#111827', '#6b7280', '#1d4ed8', '#0ea5e9', '#0d9488', '#16a34a',
  '#ca8a04', '#ea580c', '#dc2626', '#db2777', '#7c3aed', '#92400e',
];
export const HL_COLORS = ['#fde047', '#86efac', '#7dd3fc', '#f9a8d4', '#fdba74', '#c4b5fd'];

const KEY = 'inotes.settings';
const DEFAULTS: Settings = {
  theme: 'system',
  fingerDraw: false,
  sidebar: false,
  pen: { color: '#111827', width: 1.6 },
  highlighter: { color: '#fde047', width: 3.3 },
  favorites: [
    { tool: 'pen', color: '#111827', width: 1.6 },
    { tool: 'pen', color: '#1d4ed8', width: 1.6 },
    { tool: 'pen', color: '#dc2626', width: 1 },
    { tool: 'highlighter', color: '#fde047', width: 3.3 },
  ],
};
const listeners = new Set<() => void>();
let cache: Settings | null = null;

function read(): Settings {
  if (cache) return cache;
  try {
    cache = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    cache = DEFAULTS;
  }
  return cache!;
}

export function getSettings() {
  return read();
}

export function setSettings(patch: Partial<Settings>) {
  cache = { ...read(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(cache));
  listeners.forEach((l) => l());
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    read,
    () => DEFAULTS,
  );
}
