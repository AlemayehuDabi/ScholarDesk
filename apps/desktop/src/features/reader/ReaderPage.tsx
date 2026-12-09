import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, MessageSquare, ZoomIn, ZoomOut } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RightPanel } from "@/components/RightPanel";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useUi } from "@/stores/ui";
import { ReaderPanel } from "./ReaderPanel";
import { TextViewer } from "./TextViewer";
import type { Annotation, Chunk, SelectionInfo } from "./types";

const PdfViewer = lazy(() => import("./PdfViewer"));

export function ReaderPage() {
  const { t } = useTranslation("reader");
  const { docId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [scale, setScale] = useState(1.25);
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
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
        <Link to="/library" className="text-sm text-accent underline">{t("back")}</Link>
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{doc.data.title}</h1>
        {hl && hlChunk && <span className="text-xs text-muted">{t("fromCitation")}</span>}
        {paginated && (
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" aria-label={t("prev")} disabled={page <= 1} onClick={() => goTo(page - 1)}><ChevronLeft className="size-4 rtl:scale-x-[-1]" /></Button>
            <span className="text-sm" aria-live="polite">{t(isPdf ? "pageOf" : "slideOf", { n: page, total })}</span>
            <Button size="icon" variant="ghost" aria-label={t("next")} disabled={page >= total} onClick={() => goTo(page + 1)}><ChevronRight className="size-4 rtl:scale-x-[-1]" /></Button>
          </div>
        )}
        {isPdf && (
          <>
            <Button size="icon" variant="ghost" aria-label={t("zoomOut")} onClick={() => setScale((s) => Math.max(0.6, s - 0.25))}><ZoomOut className="size-4" /></Button>
            <Button size="icon" variant="ghost" aria-label={t("zoomIn")} onClick={() => setScale((s) => Math.min(3, s + 0.25))}><ZoomIn className="size-4" /></Button>
          </>
        )}
        <Button size="sm" variant="secondary" onClick={() => navigate(`/chat?mode=qa&doc=${docId}`)}><MessageSquare className="size-4" aria-hidden />{t("ask")}</Button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-auto bg-surface-2 p-4">
        {error ? <p role="alert" className="text-danger">{error}</p> : isPdf ? (
          <Suspense fallback={<p role="status">{t("loading")}</p>}>
            <PdfViewer docId={docId} page={page} scale={scale} citationBoxes={citationBoxes} annotations={annotations.data ?? []} onPageCount={setPdfPages} onSelect={setSelection} onError={setError} />
          </Suspense>
        ) : (
          <TextViewer chunks={chunks.data ?? []} page={page} highlightId={hl} paginated={paginated} onSelect={setSelection} />
        )}
        {!selection && <p className="mt-3 text-center text-xs text-muted">{t("selectText")}</p>}
      </div>

      {selection && (
        <div role="toolbar" aria-label={t("highlight")} className="fixed z-40 flex -translate-x-1/2 -translate-y-full gap-1 rounded-lg border border-border bg-surface p-1 shadow-lg" style={{ left: selection.x, top: Math.max(selection.y - 8, 8) }}>
          {isPdf && <Button size="sm" variant="ghost" onClick={() => void saveHighlight()}>{t("highlight")}</Button>}
          <Button size="sm" variant="ghost" onClick={() => { useUi.getState().openRightPanel(); setExplainText(selection.text); setSummarizeText(null); setSelection(null); }}>{t("explain")}</Button>
          <Button size="sm" variant="ghost" onClick={() => { useUi.getState().openRightPanel(); setSummarizeText(selection.text); setExplainText(null); setSelection(null); }}>{t("summarizeSelection")}</Button>
        </div>
      )}

      <RightPanel>
        <ReaderPanel docId={docId} page={page} annotations={annotations.data ?? []} explainText={explainText} summarizeText={summarizeText} onGoToPage={goTo} onClearExplain={() => setExplainText(null)} onClearSummarize={() => setSummarizeText(null)} />
      </RightPanel>
    </div>
  );
}
