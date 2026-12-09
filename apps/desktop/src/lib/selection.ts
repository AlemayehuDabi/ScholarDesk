export type Rect = [number, number, number, number];

export interface BoxLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Convert on-screen rectangles (from a text selection) into page-normalised 0..1 rectangles,
 *  independent of zoom, merging the many small per-word boxes of one line into one. */
export function normalizeRects(rects: BoxLike[], page: BoxLike): Rect[] {
  const norm = rects
    .filter((r) => r.width > 1 && r.height > 1)
    .map<Rect>((r) => [
      clamp((r.left - page.left) / page.width),
      clamp((r.top - page.top) / page.height),
      clamp((r.left + r.width - page.left) / page.width),
      clamp((r.top + r.height - page.top) / page.height),
    ]);
  norm.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const merged: Rect[] = [];
  for (const r of norm) {
    const prev = merged[merged.length - 1];
    const sameLine = prev && Math.abs(prev[1] - r[1]) < 0.006 && Math.abs(prev[3] - r[3]) < 0.01 && r[0] - prev[2] < 0.02;
    if (prev && sameLine) {
      prev[0] = Math.min(prev[0], r[0]);
      prev[2] = Math.max(prev[2], r[2]);
      prev[1] = Math.min(prev[1], r[1]);
      prev[3] = Math.max(prev[3], r[3]);
    } else merged.push([...r]);
  }
  return merged;
}

export function denormalize(rect: number[], page: { width: number; height: number }): { left: number; top: number; width: number; height: number } {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = rect;
  return { left: x0 * page.width, top: y0 * page.height, width: (x1 - x0) * page.width, height: (y1 - y0) * page.height };
}

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
