import type { Page, SectionMark } from './db';

/** A run of pages in a notebook. The first group has no `startId` when the notebook begins without a marker. */
export interface Section {
  startId?: string;
  name: string;
  color: string;
  pages: Page[];
}

export const SECTION_COLORS = ['#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#ca8a04'];

/** Splits pages (already in display order) into sections. */
export function sectionsOf(pages: Page[]): Section[] {
  const out: Section[] = [];
  for (const p of pages) {
    if (p.section || !out.length) {
      out.push(p.section ? { startId: p.id, name: p.section.name, color: p.section.color, pages: [p] } : { name: '', color: '', pages: [p] });
    } else out[out.length - 1].pages.push(p);
  }
  return out;
}

export const hasSections = (pages: Page[]) => pages.some((p) => !!p.section);

export function sectionOfPage(pages: Page[], id: string): Section | undefined {
  return sectionsOf(pages).find((s) => s.pages.some((p) => p.id === id));
}

/** The next unused color, for a new section. */
export function nextSectionColor(pages: Page[]): string {
  const used = pages.filter((p) => p.section).length;
  return SECTION_COLORS[used % SECTION_COLORS.length];
}

/**
 * New page order after moving `ids` to the end of the section that starts at `startId`
 * (undefined = the leading unnamed group). Pages that start a section stay put, since they carry its marker.
 */
export function orderForMoveToSection(pages: Page[], ids: string[], startId: string | undefined): string[] {
  const secs = sectionsOf(pages);
  const starts = new Set(secs.map((s) => s.startId).filter(Boolean));
  const moving = pages.filter((p) => ids.includes(p.id) && !starts.has(p.id)).map((p) => p.id);
  const set = new Set(moving);
  const target = secs.find((s) => s.startId === startId);
  if (!target && startId !== undefined) return pages.map((p) => p.id);
  const out: string[] = target ? [] : [...moving];
  for (const s of secs) {
    for (const p of s.pages) if (!set.has(p.id)) out.push(p.id);
    if (s === target) out.push(...moving);
  }
  return out;
}

/** New page order after moving a whole section block up (-1) or down (+1). The unnamed leading group stays first. */
export function orderForMoveSection(pages: Page[], startId: string, dir: -1 | 1): string[] {
  const secs = sectionsOf(pages);
  const i = secs.findIndex((s) => s.startId === startId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= secs.length || !secs[j].startId) return pages.map((p) => p.id);
  [secs[i], secs[j]] = [secs[j], secs[i]];
  return secs.flatMap((s) => s.pages.map((p) => p.id));
}

/** When `pageId` leaves (trash / move), the marker it carries should go to the next page of its section, if any. */
export function markerHandOff(pages: Page[], pageId: string): { to: string; mark: SectionMark } | null {
  const i = pages.findIndex((p) => p.id === pageId);
  const page = pages[i];
  if (!page?.section) return null;
  const next = pages[i + 1];
  if (!next || next.section) return null;
  return { to: next.id, mark: page.section };
}
