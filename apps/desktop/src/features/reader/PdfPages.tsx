import * as pdfjs from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { fetchBytes } from "@/lib/upload";
import { fitScale, GAP, layOut, margin, MAX_SCALE, MIN_SCALE, pageInView, pagesNear, runs, zoomStep, type Sheet, type Size } from "./layout";
import { steadySelection } from "./steady";
import "pdfjs-dist/web/pdf_viewer.css";

pdfjs.GlobalWorkerOptions.workerSrc = worker;

/** What the bar and the notes can ask of the pages. */
export interface PagesHandle { show: (page: number, box?: number[]) => void; zoom: (to: "in" | "out" | "fit") => void }
export interface Zoom { fitted: boolean; larger: boolean; smaller: boolean }
/** Something marked on a page: a highlight (its colour) or the cited passage. */
export interface Mark { id: string; rects: number[][]; color: string | null; chosen: boolean }

const PIXELS = 16_000_000; // the largest picture of one page; beyond it a page is drawn less finely instead

/** The pages of a PDF, one below the other on the desk. Only those near the window are drawn. */
function PdfPages({ ref, docId, desk, start, marks, onCount, onPage, onZoom, onFail }: {
  ref: Ref<PagesHandle>;
  docId: string;
  /** The box that scrolls. */
  desk: HTMLElement;
  /** Where to open, read once. */
  start: RefObject<{ page: number; box?: number[] }>;
  marks: ReadonlyMap<number, Mark[]>;
  onCount: (pages: number) => void; onPage: (page: number) => void; onZoom: (z: Zoom) => void; onFail: () => void;
}) {
  const [pdf, setPdf] = useState<{ doc: pdfjs.PDFDocumentProxy; sizes: Size[] } | null>(null);
  const [room, setRoom] = useState<Size | null>(null);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [near, setNear] = useState<[number, number]>([0, -1]);
  /** The page in view. `asked` is set while the desk moves to a page that was asked for: it is the one, even when more of the next one shows. */
  const page = useRef(start.current.page), asked = useRef(false), opened = useRef(false);
  const tell = useRef({ onCount, onPage, onZoom, onFail }); tell.current = { onCount, onPage, onZoom, onFail };

  useEffect(() => {
    let gone = false, open: pdfjs.PDFDocumentProxy | null = null;
    void (async () => {
      try {
        const doc = await pdfjs.getDocument({ data: await fetchBytes(`/api/v1/library/${docId}/file`) }).promise;
        if (gone) return void doc.destroy();
        open = doc;
        const size = async (n: number): Promise<Size> => { const v = (await doc.getPage(n)).getViewport({ scale: 1 }); return { w: v.width, h: v.height }; };
        const here = Math.min(Math.max(page.current, 1), doc.numPages), first = await size(1), sizes = Array.from({ length: doc.numPages }, () => first);
        sizes[here - 1] = await size(here);
        if (gone) return;
        if (page.current !== here) tell.current.onPage(page.current = here);
        tell.current.onCount(doc.numPages);
        setPdf({ doc, sizes });
        // most documents have one page size; where others differ, the desk is put right while the page in view stays put
        const real = await Promise.all(sizes.map((_, i) => size(i + 1)));
        if (!gone && real.some((s, i) => s.w !== sizes[i]!.w || s.h !== sizes[i]!.h)) setPdf({ doc, sizes: real });
      } catch { if (!gone) tell.current.onFail(); }
    })();
    return () => { gone = true; void open?.destroy(); };
  }, [docId]);

  useLayoutEffect(() => {
    const measure = () => setRoom((r) => (r?.w === desk.clientWidth && r.h === desk.clientHeight ? r : { w: desk.clientWidth, h: desk.clientHeight }));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(desk);
    return () => watch.disconnect();
  }, [desk]);

  const sheets = useMemo(() => (pdf && room ? layOut(pdf.sizes, zoom, room) : []), [pdf, room, zoom]);
  const now = useRef(sheets); now.current = sheets;

  /** The point of a page that stays where it is on screen when sizes change: under the pointer, or the top of the window. */
  const held = useRef<{ page: number; x: number; y: number; at: { x: number; y: number } } | null>(null);
  const paper = useCallback((n: number) => desk.querySelector(`[data-page="${n}"]`)?.getBoundingClientRect(), [desk]);
  const hold = useCallback((x: number, y: number) => {
    const box = desk.getBoundingClientRect(), i = now.current.findIndex((s) => s.top + s.h + GAP > desk.scrollTop + y), n = i < 0 ? now.current.length : i + 1, r = paper(n);
    held.current = r ? { page: n, x: (box.left + x - r.left) / r.width, y: (box.top + y - r.top) / r.height, at: { x, y } } : null;
  }, [desk, paper]);

  /** After the desk moved: which pages to draw, which page this is, and what to hold on to. */
  const look = useCallback((moved: boolean) => {
    if (!now.current.length) return;
    setNear((was) => { const n = pagesNear(now.current, desk.scrollTop, desk.clientHeight); return n[0] === was[0] && n[1] === was[1] ? was : n; });
    if (moved && !asked.current) {
      const n = pageInView(now.current, desk.scrollTop, desk.clientHeight, page.current);
      if (n !== page.current) tell.current.onPage(page.current = n);
    }
    if (moved) asked.current = false;
    hold(desk.clientWidth / 2, 0);
  }, [desk, hold]);
  /** Moves the desk without that counting as reading on. */
  const move = useCallback((by: { x: number; y: number }) => {
    const was = desk.scrollTop;
    desk.scrollTop += by.y; desk.scrollLeft += by.x;
    asked.current = desk.scrollTop !== was;
    look(false);
  }, [desk, look]);

  const show = useCallback((n: number, box?: number[]) => {
    const r = paper(n);
    if (page.current !== n) tell.current.onPage(page.current = n);
    if (!r) return;
    const d = desk.getBoundingClientRect(), [x0 = 0, y0 = 0, x1 = 0] = box ?? [], left = r.left - d.left + x0 * r.width, right = r.left - d.left + x1 * r.width;
    move({ x: box && (left < 0 || right > desk.clientWidth) ? left - 48 : 0, y: r.top - d.top + (box ? y0 * r.height - desk.clientHeight * 0.28 : -GAP / 2) });
  }, [desk, move, paper]);

  // after every change of size: the first time go to the asked place, later keep the held point where it was
  useLayoutEffect(() => {
    if (!sheets.length || !room?.w) return;
    if (!opened.current) { opened.current = true; show(page.current, start.current.box); return; }
    const h = held.current, r = h && paper(h.page), d = desk.getBoundingClientRect();
    if (h && r) move({ x: r.left + h.x * r.width - d.left - h.at.x, y: r.top + h.y * r.height - d.top - h.at.y });
  }, [sheets]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = page.current - 1, natural = pdf?.sizes[at], scale = natural && sheets[at] ? sheets[at].w / natural.w : 1;
  const step = useCallback((to: "in" | "out" | "fit") => {
    const size = pdf?.sizes[page.current - 1];
    if (!size || !room) return;
    hold(desk.clientWidth / 2, desk.clientHeight / 2);
    setZoom(to === "fit" ? "fit" : zoomStep(now.current[page.current - 1]!.w / size.w, fitScale(size, room), to));
  }, [desk, hold, pdf, room]);
  useImperativeHandle(ref, () => ({ show, zoom: step }), [show, step]);
  const fitted = zoom === "fit", larger = scale < MAX_SCALE - 0.01, smaller = scale > MIN_SCALE + 0.01;
  useEffect(() => { tell.current.onZoom({ fitted, larger, smaller }); }, [fitted, larger, smaller]);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => { frame ||= requestAnimationFrame(() => { frame = 0; look(true); }); };
    // Ctrl and the wheel, and pinching on a trackpad (which browsers report the same way), zoom the document and not
    // the whole app. It needs a listener that is not passive, or the browser's own zoom cannot be stopped.
    const onWheel = (e: WheelEvent) => {
      const s = now.current[page.current - 1], size = pdf?.sizes[page.current - 1];
      if ((!e.ctrlKey && !e.metaKey) || !s || !size) return;
      e.preventDefault();
      // a pinch sends many small steps, a wheel one big one: that is one step of the buttons
      const d = desk.getBoundingClientRect(), k = (s.w / size.w) * Math.exp(Math.max(-18, Math.min(18, -e.deltaY)) * 0.01);
      hold(e.clientX - d.left, e.clientY - d.top);
      setZoom(Math.min(MAX_SCALE, Math.max(MIN_SCALE, k)));
    };
    desk.addEventListener("scroll", onScroll, { passive: true });
    desk.addEventListener("wheel", onWheel, { passive: false });
    return () => { cancelAnimationFrame(frame); desk.removeEventListener("scroll", onScroll); desk.removeEventListener("wheel", onWheel); };
  }, [desk, hold, look, pdf]);
  useEffect(() => steadySelection(desk), [desk]);

  if (!pdf || !room) return null; // the page shows blank paper until then
  const pad = margin(room);
  return (
    <div className="sd-pdf mx-auto flex flex-col items-center" style={{ width: `max(100%, ${Math.max(...sheets.map((s) => s.w)) + 2 * pad}px)`, gap: GAP, paddingBlock: pad }}>
      {Array.from({ length: Math.ceil(sheets.length / GROUP) }, (_, g) => {
        const first = g * GROUP, within = (i: number) => Math.min(Math.max(i, first - 1), first + GROUP);
        return <Group key={g} doc={pdf.doc} sizes={pdf.sizes} sheets={sheets} first={first} from={within(near[0])} to={within(near[1])} marks={marks} />;
      })}
    </div>
  );
}

/** Reading on changes the bar and the panel, not the pages. */
export default memo(PdfPages);

const GROUP = 24;
/** Some pages in a row. Reading on goes through the groups at the window only, however long the document is. */
const Group = memo(function Group({ doc, sizes, sheets, first, from, to, marks }: { doc: pdfjs.PDFDocumentProxy; sizes: Size[]; sheets: Sheet[]; first: number; from: number; to: number; marks: ReadonlyMap<number, Mark[]> }) {
  return <>{sheets.slice(first, first + GROUP).map((s, k) => {
    const i = first + k;
    return <Page key={i} doc={doc} n={i + 1} w={s.w} h={s.h} natural={sizes[i]!.w} near={i >= from && i <= to} marks={marks.get(i + 1)} />;
  })}</>;
});

/** One page: blank paper of the right size, then the drawing, the marks, and invisible words to select. */
const Page = memo(function Page({ doc, n, w, h, natural, near, marks }: { doc: pdfjs.PDFDocumentProxy; n: number; w: number; h: number; natural: number; near: boolean; marks?: Mark[] }) {
  const { t } = useTranslation("reader");
  const picture = useRef<HTMLDivElement>(null), words = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"blank" | "drawn" | "failed">("blank");
  const layer = useRef<pdfjs.TextLayer | null>(null), drawn = useRef("");
  const [again, setAgain] = useState(0);

  useEffect(() => {
    if (!near) {
      const s = window.getSelection();
      if (!drawn.current || (s?.rangeCount && !s.isCollapsed && s.getRangeAt(0).intersectsNode(words.current!))) return; // someone is selecting across pages
      picture.current!.replaceChildren(); words.current!.replaceChildren(); layer.current = null; drawn.current = "";
      setState("blank");
      return;
    }
    if (drawn.current === `${w}x${h}`) return;
    let off = false, task: pdfjs.RenderTask | null = null;
    // while zooming, the page already drawn is stretched until the size rests
    const wait = window.setTimeout(() => void (async () => {
      try {
        const p = await doc.getPage(n);
        if (off) return;
        const fine = Math.min(window.devicePixelRatio || 1, Math.sqrt(PIXELS / (w * h))), canvas = document.createElement("canvas");
        canvas.width = Math.round(w * fine); canvas.height = Math.round(h * fine);
        const viewport = p.getViewport({ scale: canvas.width / natural });
        task = p.render({ canvasContext: canvas.getContext("2d", { alpha: false })!, viewport });
        await task.promise;
        if (off) return;
        picture.current!.replaceChildren(canvas);
        drawn.current = `${w}x${h}`;
        setState("drawn");
        const on = p.getViewport({ scale: w / natural });
        if (layer.current) return void layer.current.update({ viewport: on }); // keeps what is selected
        const box = Object.assign(document.createElement("div"), { className: "textLayer" });
        const text = new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: box, viewport: on });
        await text.render();
        if (off) return;
        layer.current = text;
        box.append(Object.assign(document.createElement("div"), { className: "endOfContent" }));
        words.current!.replaceChildren(box);
      } catch (e) { if (!off && (e as Error).name !== "RenderingCancelledException") setState("failed"); }
    })(), drawn.current ? 140 : 20);
    return () => { off = true; window.clearTimeout(wait); task?.cancel(); };
  }, [doc, n, w, h, natural, near, again]);

  return (
    <div role="group" aria-label={t("pageName", { n })} data-page={n} className="sd-paper relative shrink-0" style={{ width: w, height: h, "--scale-factor": w / natural } as CSSProperties}>
      <div ref={picture} className={cn("sd-picture absolute inset-0 overflow-hidden", state !== "drawn" && "opacity-0")} />
      {near && marks?.map((m) => <MarkBoxes key={m.id} mark={m} />)}
      <div ref={words} />
      {state === "failed" && <div role="alert" className="absolute inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center text-[0.875rem] text-[#3a4541]">{t("pageFailed")}<Button size="sm" variant="secondary" onClick={() => { setState("blank"); setAgain((x) => x + 1); }}>{t("common:actions.retry")}</Button></div>}
    </div>
  );
});

/** A highlight in its colour. The cited passage is one quiet block with a brass rule beside it, so it is not taken for one. */
function MarkBoxes({ mark: { rects, color, chosen } }: { mark: Mark }) {
  if (!color) return <>{runs(rects).map(([x0 = 0, y0 = 0, x1 = 0, y1 = 0], i) => (
    <span key={i} aria-hidden data-cited className="pointer-events-none absolute rounded-[2px]" style={{ left: `calc(${x0 * 100}% - 12px)`, top: `calc(${y0 * 100}% - 4px)`, width: `calc(${(x1 - x0) * 100}% + 18px)`, height: `calc(${(y1 - y0) * 100}% + 8px)`, background: "rgb(180 138 58 / 15%)", borderLeft: "3px solid #b48a3a", mixBlendMode: "multiply" }} />
  ))}</>;
  return <>{rects.map(([x0 = 0, y0 = 0, x1 = 0, y1 = 0], i) => (
    <span key={i} aria-hidden className={cn("pointer-events-none absolute rounded-[2px]", chosen && "outline outline-2 outline-offset-1 outline-[#b48a3a]")} style={{ left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%`, background: color, mixBlendMode: "multiply" }} />
  ))}</>;
}
