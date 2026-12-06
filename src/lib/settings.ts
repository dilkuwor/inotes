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
  /** When the last JSON backup was exported. */
  lastBackupAt: number;
  /** When the backup reminder was last dismissed. */
  backupSnoozedAt: number;
  /** "Add to Home Screen" tip dismissed. */
  installTipDismissed: boolean;
  /** The user agreed that pages they ask about are sent to the AI service. */
  aiConsent: boolean;
  /** Hold at the end of a stroke to turn it into a clean shape. */
  shapeSnap: boolean;
  /** Eraser removes whole strokes ('stroke') or only what it touches ('pixel'). */
  eraserMode: 'stroke' | 'pixel';
  /** Library subjects sidebar shown on wide screens. */
  librarySidebar: boolean;
  /** Visual design of the app. */
  design: Design;
}

export type Design = 'classic' | 'paper' | 'minimal' | 'vivid';
export const DESIGNS: { id: Design; label: string; hint: string }[] = [
  { id: 'classic', label: 'Classic', hint: 'The original look' },
  { id: 'paper', label: 'Paper', hint: 'Warm stationery, serif titles' },
  { id: 'minimal', label: 'Minimal', hint: 'Quiet, monochrome, flat' },
  { id: 'vivid', label: 'Vivid', hint: 'Subject colors tint the app' },
];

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
  lastBackupAt: 0,
  backupSnoozedAt: 0,
  installTipDismissed: false,
  aiConsent: false,
  shapeSnap: true,
  eraserMode: 'stroke',
  librarySidebar: true,
  design: 'classic',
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
