import { describe, expect, it } from 'vitest';
import type { Point } from './db';
import { recognizeShape } from './shapes';

const wobble = (i: number) => Math.sin(i * 1.7) * 1.5;
const line = (a: [number, number], b: [number, number], n = 30): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n + wobble(i), a[1] + ((b[1] - a[1]) * i) / n + wobble(i + 3), 0.5]);
const poly = (...corners: [number, number][]): Point[] => corners.slice(1).flatMap((c, i) => line(corners[i], c, 20).slice(i ? 1 : 0));
const circle = (cx: number, cy: number, rx: number, ry: number): Point[] =>
  Array.from({ length: 61 }, (_, i) => {
    const t = (i / 60) * Math.PI * 2;
    return [cx + rx * Math.cos(t) + wobble(i), cy + ry * Math.sin(t) + wobble(i + 1), 0.5];
  });

describe('recognizeShape', () => {
  it('finds straight lines and snaps them to the axis', () => {
    const s = recognizeShape(line([100, 100], [400, 104]));
    expect(s?.kind).toBe('line');
    const last = s!.points.at(-1)!;
    expect(last[1]).toBeCloseTo(s!.points[0][1], 5);
  });

  it('finds rectangles, triangles, circles and ellipses', () => {
    expect(recognizeShape(poly([100, 100], [400, 100], [400, 300], [100, 300], [100, 100]))?.kind).toBe('rectangle');
    expect(recognizeShape(poly([100, 300], [250, 80], [400, 300], [100, 300]))?.kind).toBe('triangle');
    expect(recognizeShape(circle(300, 300, 120, 120))?.kind).toBe('circle');
    expect(recognizeShape(circle(300, 300, 200, 90))?.kind).toBe('ellipse');
  });

  it('finds a one-stroke arrow', () => {
    const pts = [...line([100, 300], [400, 300]), ...line([400, 300], [370, 280], 6).slice(1)];
    expect(recognizeShape(pts)?.kind).toBe('arrow');
  });

  it('leaves scribbles alone', () => {
    const scribble: Point[] = Array.from({ length: 80 }, (_, i) => [100 + i * 4, 200 + Math.sin(i / 2) * 40, 0.5]);
    expect(recognizeShape(scribble)).toBeNull();
    expect(recognizeShape(line([0, 0], [5, 5]))).toBeNull();
  });
});
