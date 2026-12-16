import { useEffect, useRef, useState } from "react";
import { fetchBytes } from "@/lib/upload";
import { normalizeRects } from "@/lib/selection";
import { HIGHLIGHT_COLORS, type Annotation, type SelectionInfo } from "./types";
import "pdfjs-dist/web/pdf_viewer.css";

interface Props {
  docId: string;
  page: number;
  scale: number;
  citationBoxes: number[][]; // the passage a citation points at, normalised
  annotations: Annotation[];
  onPageCount: (n: number) => void;
  onSelect: (s: SelectionInfo | null) => void;
  onError: (message: string) => void;
}

type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;

/** pdf.js page view: canvas + selectable text layer + highlight overlay (all in page-relative units). */
export default function PdfViewer({ docId, page, scale, citationBoxes, annotations, onPageCount, onSelect, onError }: Props) {
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textLayer = useRef<HTMLDivElement>(null);
  const pageEl = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    let cancelled = false;
    let loaded: PdfDoc | null = null;
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        const data = await fetchBytes(`/api/v1/library/${docId}/file`);
        loaded = await pdfjs.getDocument({ data }).promise;
        if (cancelled) return void loaded.destroy();
        setDoc(loaded);
        onPageCount(loaded.numPages);
      } catch (e) {
        if (!cancelled) onError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; void loaded?.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    void (async () => {
      const pdfjs = await import("pdfjs-dist");
      const p = await doc.getPage(Math.min(Math.max(page, 1), doc.numPages));
      if (cancelled) return;
      const viewport = p.getViewport({ scale });
      const dpr = window.devicePixelRatio || 1;
      const c = canvas.current!;
      c.width = Math.floor(viewport.width * dpr);
      c.height = Math.floor(viewport.height * dpr);
      c.style.width = `${viewport.width}px`;
      c.style.height = `${viewport.height}px`;
      setSize({ width: viewport.width, height: viewport.height });
      const render = p.render({ canvasContext: c.getContext("2d")!, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      task = render;
      try {
        await render.promise;
      } catch { return; /* cancelled by a newer render */ }
      if (cancelled || !textLayer.current) return;
      textLayer.current.replaceChildren();
      textLayer.current.style.setProperty("--scale-factor", String(scale));
      await new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: textLayer.current, viewport }).render();
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, page, scale]);

  const handleMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !pageEl.current) return onSelect(null);
    const text = sel.toString().trim();
    if (!text) return onSelect(null);
    const range = sel.getRangeAt(0);
    const rects = normalizeRects(Array.from(range.getClientRects()), pageEl.current.getBoundingClientRect());
    const last = range.getBoundingClientRect();
    onSelect({ page, rects, text, x: last.left + last.width / 2, y: last.top });
  };

  const box = (r: number[], key: string, color: string) => {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = r;
    return <div key={key} aria-hidden className="pointer-events-none absolute rounded-sm" style={{ left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%`, background: color, mixBlendMode: "multiply" }} />;
  };

  return (
    <div ref={pageEl} className="relative mx-auto bg-white shadow-float" style={{ width: size.width || undefined, height: size.height || undefined }} onMouseUp={handleMouseUp} data-testid="pdf-page">
      <canvas ref={canvas} />
      {citationBoxes.map((r, i) => box(r, `c${i}`, "rgba(180,138,58,0.34)"))}
      {annotations.filter((a) => a.page === page).flatMap((a) => a.rects.map((r, i) => box(r, `${a.id}-${i}`, HIGHLIGHT_COLORS[a.color] ?? HIGHLIGHT_COLORS.yellow!)))}
      <div ref={textLayer} className="textLayer" />
    </div>
  );
}
