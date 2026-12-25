import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

/** The list with the items at `from` moved together so that they stand before the item now at `to` (or last). */
export function moveItems<T>(list: T[], from: number[], to: number): T[] {
  const picked = new Set(from);
  const rest = (a: number, b: number) => list.slice(a, b).filter((_, i) => !picked.has(a + i));
  return [...rest(0, to), ...list.filter((_, i) => picked.has(i)), ...rest(to, list.length)];
}

/** Drag items of a vertical list with the pointer. (HTML drag and drop does not work inside the desktop app's window
 *  on Windows, where the window itself takes dropped files.) Items carry `data-index`. */
export function useReorder(list: RefObject<HTMLElement | null>, enabled: boolean, onMove: (from: number, to: number) => void) {
  /** While dragging: the item being moved and the gap it would go to. */
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const state = useRef<{ from: number; y: number; to: number; on: boolean } | null>(null);
  const moved = useRef(false);
  const move = useRef(onMove);
  move.current = onMove;

  const stop = useCallback((apply: boolean) => {
    const s = state.current;
    state.current = null;
    setDrag(null);
    if (s?.on && apply && s.to !== s.from && s.to !== s.from + 1) move.current(s.from, s.to);
  }, []);

  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const s = state.current, box = list.current;
      if (!s || !box) return;
      if (!s.on && Math.abs(e.clientY - s.y) < 6) return;
      s.on = true; moved.current = true;
      const items = [...box.querySelectorAll<HTMLElement>("[data-index]")];
      const after = items.filter((i) => { const r = i.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; });
      s.to = after.length ? Number(after.at(-1)!.dataset.index) + 1 : 0;
      const edge = box.getBoundingClientRect();
      if (e.clientY < edge.top + 28) box.scrollBy({ top: -12 }); else if (e.clientY > edge.bottom - 28) box.scrollBy({ top: 12 });
      setDrag({ from: s.from, to: s.to });
    };
    const up = () => stop(true), cancel = () => stop(false);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && state.current?.on) { e.preventDefault(); e.stopPropagation(); stop(false); } };
    window.addEventListener("pointermove", onPointer);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", onPointer); window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel); window.removeEventListener("keydown", key, true);
    };
  }, [list, stop]);

  return {
    drag,
    start: (index: number) => (e: ReactPointerEvent) => { moved.current = false; if (enabled && e.button === 0) state.current = { from: index, y: e.clientY, to: index, on: false }; },
    /** True right after a drag, for the click that ends it. */
    justMoved: () => { const m = moved.current; moved.current = false; return m; },
  };
}
