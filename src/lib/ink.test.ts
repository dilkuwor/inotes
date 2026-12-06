import { describe, expect, it } from 'vitest';
import type { Stroke } from './db';
import {
  hitStroke,
  outline,
  outlineToSvg,
  pointInPolygon,
  strokeBounds,
  strokeInLasso,
  translateStroke,
  unionRect,
} from './ink';

const stroke = (points: [number, number][], tool: Stroke['tool'] = 'pen'): Stroke => ({
  id: 's',
  pageId: 'p',
  z: 1,
  tool,
  color: '#000',
  width: 4,
  points: points.map(([x, y]) => [x, y, 0.5]),
});

const square = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];

describe('ink geometry', () => {
  it('hits a stroke near its line and misses far away', () => {
    const s = stroke([
      [0, 0],
      [100, 0],
    ]);
    expect(hitStroke(s, 50, 5, 4)).toBe(true);
    expect(hitStroke(s, 50, 40, 4)).toBe(false);
    expect(hitStroke(s, 200, 0, 4)).toBe(false);
  });

  it('hits single-point strokes (dots)', () => {
    expect(hitStroke(stroke([[10, 10]]), 12, 12, 4)).toBe(true);
  });

  it('point in polygon', () => {
    expect(pointInPolygon(50, 50, square)).toBe(true);
    expect(pointInPolygon(150, 50, square)).toBe(false);
  });

  it('lasso selects strokes mostly inside', () => {
    expect(strokeInLasso(stroke([[10, 10], [20, 20], [30, 30]]), square)).toBe(true);
    expect(strokeInLasso(stroke([[10, 10], [200, 200], [300, 300]]), square)).toBe(false);
  });

  it('translates strokes without mutating the original', () => {
    const s = stroke([[1, 2]]);
    const t = translateStroke(s, 10, 20);
    expect(t.points[0]).toEqual([11, 22, 0.5]);
    expect(s.points[0]).toEqual([1, 2, 0.5]);
  });

  it('bounds include the stroke thickness', () => {
    const b = strokeBounds(stroke([[10, 10], [20, 30]]));
    expect(b.x).toBeLessThan(10);
    expect(b.y + b.h).toBeGreaterThan(30);
  });

  it('unions rects', () => {
    expect(unionRect([])).toBeNull();
    expect(unionRect([{ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }])).toEqual({ x: 0, y: 0, w: 15, h: 15 });
  });

  it('produces a closed SVG outline for pen and highlighter', () => {
    for (const tool of ['pen', 'highlighter'] as const) {
      const svg = outlineToSvg(outline(stroke([[0, 0], [50, 10], [100, 0]], tool)));
      expect(svg.startsWith('M')).toBe(true);
      expect(svg.endsWith('Z')).toBe(true);
    }
  });
});

import { eraseStrokePart, xformItem, xformStroke } from './ink';

describe('pixel eraser', () => {
  const s = { id: 's', pageId: 'p', z: 1, tool: 'pen' as const, color: '#000', width: 2, points: [[0, 0, 0.5], [200, 0, 0.5]] as [number, number, number][] };

  it('splits a stroke where the eraser crosses it', () => {
    const pieces = eraseStrokePart(s, 100, 0, 10)!;
    expect(pieces).toHaveLength(2);
    expect(pieces[0].at(-1)![0]).toBeLessThan(92);
    expect(pieces[1][0][0]).toBeGreaterThan(108);
  });

  it('returns null when the eraser misses', () => {
    expect(eraseStrokePart(s, 100, 50, 10)).toBeNull();
  });

  it('removes the whole stroke when fully covered', () => {
    const dot = { ...s, points: [[0, 0, 0.5], [4, 0, 0.5]] as [number, number, number][] };
    expect(eraseStrokePart(dot, 2, 0, 12)).toEqual([]);
  });
});

describe('selection transforms', () => {
  it('scales and rotates strokes around a centre', () => {
    const st = { id: 's', pageId: 'p', z: 1, tool: 'pen' as const, color: '#000', width: 2, points: [[110, 100, 0.5]] as [number, number, number][] };
    const out = xformStroke(st, { dx: 0, dy: 0, s: 2, rot: Math.PI / 2, cx: 100, cy: 100 });
    expect(out.points[0][0]).toBeCloseTo(100);
    expect(out.points[0][1]).toBeCloseTo(120);
    expect(out.width).toBe(4);
  });

  it('scales items around their centre and keeps text height', () => {
    const it = { id: 'i', pageId: 'p', z: 1, type: 'text' as const, x: 0, y: 0, w: 100, h: 30, data: 'x' };
    const out = xformItem(it, { dx: 10, dy: 0, s: 2, rot: 0, cx: 50, cy: 15 });
    expect(out.w).toBe(200);
    expect(out.h).toBe(30);
    expect(out.x).toBe(-40);
  });
});
