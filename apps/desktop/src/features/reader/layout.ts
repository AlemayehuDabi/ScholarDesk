export interface Size { w: number; h: number }
/** A page on the desk: its size there, and where it starts from the top. */
export interface Sheet extends Size { top: number }

export const GAP = 16;
export const MIN_SCALE = 0.5;
export const MAX_SCALE = 4;
/** Lines longer than this are hard to follow, so a fitted page stops growing here... */
const COMFORT = 960;
export const margin = (desk: Size) => (desk.w < 640 ? 16 : 24);
const between = (lo: number, x: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The size of a fitted page: as wide as the desk, up to a comfortable width. A wide page (a slide, a table) may grow
 *  further, as long as all of it still shows. */
export function fitScale(page: Size, desk: Size): number {
  const pad = margin(desk) * 2;
  return between(0.2, Math.min((desk.w - pad) / page.w, Math.max(COMFORT / page.w, (desk.h - pad) / page.h)), MAX_SCALE);
}

/** One step larger or smaller, stopping at the fitted size on the way past it. */
export function zoomStep(now: number, fitted: number, to: "in" | "out"): number | "fit" {
  const next = between(MIN_SCALE, to === "in" ? now * 1.2 : now / 1.2, MAX_SCALE), near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  return near(next, fitted) || (!near(now, fitted) && (now < fitted) !== (next < fitted)) ? "fit" : next;
}

/** Every page one below the other. */
export function layOut(pages: Size[], zoom: number | "fit", desk: Size): Sheet[] {
  let top = margin(desk);
  return pages.map((p) => {
    const k = zoom === "fit" ? fitScale(p, desk) : zoom, s = { w: Math.round(p.w * k), h: Math.round(p.h * k), top };
    top += s.h + GAP;
    return s;
  });
}

/** The page someone is on (from 1): the one they were on while all of it shows, else the one that fills most of the window. */
export function pageInView(sheets: Sheet[], from: number, height: number, now: number): number {
  const seen = (s: Sheet | undefined) => (s ? Math.min(s.top + s.h, from + height) - Math.max(s.top, from) : 0);
  const here = sheets[now - 1];
  if (here && seen(here) >= here.h - 1) return now;
  let best = 0;
  for (let i = 1; i < sheets.length; i++) if (seen(sheets[i]) > seen(sheets[best])) best = i;
  return best + 1;
}

/** The pages to have ready (places in the list): those in the window, one screen around it, and at least one neighbour each side. */
export function pagesNear(sheets: Sheet[], from: number, height: number): [number, number] {
  const first = (y: number) => { const i = sheets.findIndex((s) => s.top + s.h > y); return i < 0 ? sheets.length - 1 : i; };
  const top = first(from), end = first(from + height);
  return [Math.max(0, Math.min(top - 1, first(from - height))), Math.min(sheets.length - 1, Math.max(end + 1, first(from + 2 * height)))];
}

/** The boxes of a passage that follow each other in one column, as one; another column keeps its own. */
export function runs(boxes: number[][]): number[][] {
  const out: number[][] = [];
  for (const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] of [...boxes].sort((a, b) => a[1]! - b[1]!)) {
    const r = out.find((o) => y0 - o[3]! < 0.03 && Math.min(x1, o[2]!) - Math.max(x0, o[0]!) > 0.3 * Math.min(x1 - x0, o[2]! - o[0]!));
    if (r) r.splice(0, 4, Math.min(r[0]!, x0), r[1]!, Math.max(r[2]!, x1), Math.max(r[3]!, y1)); else out.push([x0, y0, x1, y1]);
  }
  return out;
}
