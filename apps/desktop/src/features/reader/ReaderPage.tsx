import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, MessageSquare, ZoomIn, ZoomOut } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RightPanel } from "@/components/RightPanel";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useUi } from "@/stores/ui";
import { ReaderPanel } from "./ReaderPanel";
import { TextViewer } from "./TextViewer";
import type { Annotation, Chunk, SelectionInfo } from "./types";

/** Buttons on the dark floating selection toolbar. */
const SEL_BTN = "text-[#e9efec] hover:bg-white/10 hover:text-white";

/** The opening size is also the smallest: the document can only be zoomed in from here. */
const MIN_SCALE = 1.25;
const MAX_SCALE = 3;
const clampScale = (v: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, v));

const PdfViewer = lazy(() => import("./PdfViewer"));

export function ReaderPage() {
  const { t } = useTranslation("reader");
  const { docId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [scale, setScale] = useState(MIN_SCALE);
  const scroller = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [explainText, setExplainText] = useState<string | null>(null);
  const [summarizeText, setSummarizeText] = useState<string | null>(null);
  const [pdfPages, setPdfPages] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const doc = useQuery({
    queryKey: ["doc", docId],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/library/{doc_id}", { params: { path: { doc_id: docId } } })) as unknown as { id: string; title: string; mime: string; pages: number | null; status: string },
  });
  const chunks = useQuery({
    queryKey: ["chunks", docId], enabled: doc.data?.status === "ready",
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/library/{doc_id}/chunks", { params: { path: { doc_id: docId } } })) as unknown as Chunk[],
  });
  const annotations = useQuery({
    queryKey: ["annotations", docId],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/library/{doc_id}/annotations", { params: { path: { doc_id: docId } } })) as unknown as Annotation[],
  });

  const isPdf = doc.data?.mime === "application/pdf";
  // Ctrl+wheel and trackpad pinch (which browsers report as Ctrl+wheel) zoom the document, not the whole app.
  // Needs a non-passive listener so the browser's own page zoom can be cancelled.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !isPdf) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setScale((s) => clampScale(s * Math.exp(-e.deltaY * 0.01)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [isPdf, doc.data?.status]);
  const paginated = isPdf || doc.data?.mime?.includes("presentationml") === true;
  const total = pdfPages ?? doc.data?.pages ?? 1;
  const page = Math.min(Math.max(Number(params.get("page") ?? 1) || 1, 1), Math.max(total, 1));
  const hl = params.get("hl");
  const hlChunk = chunks.data?.find((c) => c.id === hl) ?? null;
  const citationBoxes = (hlChunk?.boxes ?? []).filter((b) => b.page === page).map((b) => b.box);
  const goTo = (p: number) => setParams((old) => { const n = new URLSearchParams(old); n.set("page", String(p)); return n; }, { replace: true });

  const saveHighlight = async () => {
    if (!selection) return;
    await (await api()).POST("/api/v1/library/{doc_id}/annotations", { params: { path: { doc_id: docId } }, body: { page: selection.page, rects: selection.rects, quote: selection.text, note: "", color: "yellow" } });
    window.getSelection()?.removeAllRanges();
    setSelection(null);
    void qc.invalidateQueries({ queryKey: ["annotations", docId] });
  };

  if (doc.isError) return <div className="p-8" role="alert">{t("couldNotOpen")}</div>;
  if (!doc.data) return <div className="p-8" role="status">{t("loading")}</div>;
  if (doc.data.status !== "ready") return <div className="p-8" role="status">{t("notReady", { status: doc.data.status })}</div>;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-bg px-5 py-2">
        <Link to="/library" className="inline-flex items-center gap-1 text-sm text-muted hover:text-text"><ChevronLeft className="size-4 rtl:scale-x-[-1]" aria-hidden />{t("back")}</Link>
        <h1 className="min-w-0 flex-1 truncate text-[15px] font-medium">{doc.data.title}</h1>
        {hl && hlChunk && <span className="rounded border border-brass-rule bg-brass-wash px-1.5 py-0.5 text-xs font-medium text-brass-ink">{t("fromCitation")}</span>}
        {isPdf && (
          <>
            <Button size="icon" variant="ghost" aria-label={t("zoomOut")} disabled={scale <= MIN_SCALE} onClick={() => setScale((s) => clampScale(s - 0.25))}><ZoomOut className="size-4" /></Button>
            <Button size="icon" variant="ghost" aria-label={t("zoomIn")} disabled={scale >= MAX_SCALE} onClick={() => setScale((s) => clampScale(s + 0.25))}><ZoomIn className="size-4" /></Button>
          </>
        )}
        <Button size="sm" variant="secondary" onClick={() => navigate(`/chat?mode=qa&doc=${docId}`)}><MessageSquare className="size-4" aria-hidden />{t("ask")}</Button>
      </div>

      <div className="relative min-h-0 flex-1">
      <div ref={scroller} className="h-full overflow-auto bg-surface-2 p-6 pb-24">
        {error ? <p role="alert" className="text-danger">{error}</p> : isPdf ? (
          <Suspense fallback={<p role="status">{t("loading")}</p>}>
            <PdfViewer docId={docId} page={page} scale={scale} citationBoxes={citationBoxes} annotations={annotations.data ?? []} onPageCount={setPdfPages} onSelect={setSelection} onError={setError} />
          </Suspense>
        ) : (
          <TextViewer chunks={chunks.data ?? []} page={page} highlightId={hl} paginated={paginated} onSelect={setSelection} />
        )}
        {!selection && <p className="mt-4 text-center text-[13px] text-muted">{t("selectText")}</p>}
      </div>
      {paginated && (
        <div role="navigation" aria-label={t(isPdf ? "pageOf" : "slideOf", { n: page, total })} className="pointer-events-none absolute inset-x-0 bottom-5 z-30 flex justify-center">
          <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-border-strong bg-surface p-1.5 shadow-float">
            <Button size="icon" variant="ghost" aria-label={t("prev")} disabled={page <= 1} onClick={() => goTo(page - 1)}><ChevronLeft className="size-5 rtl:scale-x-[-1]" /></Button>
            <span className="min-w-28 text-center text-sm font-medium tabular-nums" aria-live="polite">{t(isPdf ? "pageOf" : "slideOf", { n: page, total })}</span>
            <Button size="icon" variant="ghost" aria-label={t("next")} disabled={page >= total} onClick={() => goTo(page + 1)}><ChevronRight className="size-5 rtl:scale-x-[-1]" /></Button>
          </div>
        </div>
      )}
      </div>

      {selection && (
        <div role="toolbar" aria-label={t("highlight")} className="fixed z-40 flex -translate-x-1/2 -translate-y-full gap-0.5 rounded-xl bg-[#18211e] p-1 shadow-float" style={{ left: selection.x, top: Math.max(selection.y - 8, 8) }}>
          {isPdf && <Button size="sm" variant="ghost" className={SEL_BTN} onClick={() => void saveHighlight()}>{t("highlight")}</Button>}
          <Button size="sm" variant="ghost" className={SEL_BTN} onClick={() => { useUi.getState().openRightPanel(); setExplainText(selection.text); setSummarizeText(null); setSelection(null); }}>{t("explain")}</Button>
          <Button size="sm" variant="ghost" className={SEL_BTN} onClick={() => { useUi.getState().openRightPanel(); setSummarizeText(selection.text); setExplainText(null); setSelection(null); }}>{t("summarizeSelection")}</Button>
        </div>
      )}

      <RightPanel>
        <ReaderPanel docId={docId} page={page} annotations={annotations.data ?? []} explainText={explainText} summarizeText={summarizeText} onGoToPage={goTo} onClearExplain={() => setExplainText(null)} onClearSummarize={() => setSummarizeText(null)} />
      </RightPanel>
    </div>
  );
}
