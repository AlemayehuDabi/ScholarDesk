/** Between the lines of a drawn page there is nothing to select, and the browser answers by jumping to the end of the
 *  page. While the mouse selects, a block that cannot be selected lies right behind the last selected word and catches
 *  the pointer (the way pdf.js's own viewer does it). */
export function steadySelection(desk: HTMLElement): () => void {
  let down = false, before: Range | null = null;
  const layers = () => desk.querySelectorAll<HTMLElement>(".textLayer");
  const press = (e: MouseEvent) => { down = true; (e.target as Element | null)?.closest?.(".textLayer")?.classList.add("selecting"); };
  const rest = () => {
    down = false; before = null;
    for (const l of layers()) { const end = l.querySelector<HTMLElement>(".endOfContent"); l.classList.remove("selecting"); if (end) { end.removeAttribute("style"); l.append(end); } }
  };
  const change = () => {
    const s = window.getSelection();
    if (!down || !s?.rangeCount) return;
    const r = s.getRangeAt(0);
    for (const l of layers()) l.classList.toggle("selecting", r.intersectsNode(l));
    const startMoves = !!before && (r.compareBoundaryPoints(Range.END_TO_END, before) === 0 || r.compareBoundaryPoints(Range.START_TO_END, before) === 0);
    const at = startMoves ? r.startContainer : r.endContainer, word = at instanceof Text ? at.parentElement : (at as Element);
    const layer = word?.parentElement?.closest<HTMLElement>(".textLayer"), end = layer?.querySelector<HTMLElement>(".endOfContent");
    if (word && layer && end && word !== end) {
      Object.assign(end.style, { width: layer.style.width, height: layer.style.height });
      word.parentElement!.insertBefore(end, startMoves ? word : word.nextSibling);
    }
    before = r.cloneRange();
  };
  desk.addEventListener("mousedown", press);
  document.addEventListener("mouseup", rest); document.addEventListener("dragend", rest); window.addEventListener("blur", rest); document.addEventListener("selectionchange", change);
  return () => { desk.removeEventListener("mousedown", press); document.removeEventListener("mouseup", rest); document.removeEventListener("dragend", rest); window.removeEventListener("blur", rest); document.removeEventListener("selectionchange", change); };
}
