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
