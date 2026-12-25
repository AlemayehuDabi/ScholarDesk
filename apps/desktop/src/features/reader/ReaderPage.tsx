import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Empty, Page, PageBar } from "@/components/page";
import { Notice, ToolButton } from "@/components/tools";
import { Button, ProgressBar } from "@/components/ui";
import type { DocRow } from "@/features/library/hooks";
import { sayError, sayStep } from "@/features/library/text";
import { useWork } from "@/features/library/work";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useUi } from "@/stores/ui";
import { useAnswer } from "./answer";
import { selectWithKeys } from "./keys";
import { Notes, useHighlights } from "./Notes";
import type { Mark, PagesHandle, Zoom } from "./PdfPages";
import { ReaderBar } from "./ReaderBar";
import { ReaderPanel, type Made, type Passage, type Tab } from "./ReaderPanel";
import { byPage, usePicked } from "./selection";
import { SelectionTools } from "./SelectionTools";
import { OpeningSheet, SlideSheet, TextDocument } from "./TextView";
import { HIGHLIGHT_COLORS, type Annotation, type Chunk, type ReaderDoc } from "./types";
import "./reader.css";

const PdfPages = lazy(() => import("./PdfPages"));

type NewMark = ReturnType<typeof byPage>[number];

const ToLibrary = ({ quiet = false }: { quiet?: boolean }) => {
  const { t } = useTranslation("reader");
  const navigate = useNavigate();
  return <Button variant={quiet ? "secondary" : "primary"} onClick={() => navigate("/library")}>{t("toLibrary")}</Button>;
};

export function ReaderPage() {
  const { docId = "" } = useParams();
  return <Opening key={docId} docId={docId} />;
}

/** The document while it is not there to read yet: being opened, being prepared, damaged, or gone. */
function Opening({ docId }: { docId: string }) {
  const { t } = useTranslation("reader"), { t: lib } = useTranslation("library");
  const step = useWork((s) => s.reading[docId]); // known when the file was added since the app started
  const qc = useQueryClient();
  const doc = useQuery({
    queryKey: ["doc", docId],
    queryFn: async () => {
      const res = await (await api()).GET("/api/v1/library/{doc_id}", { params: { path: { doc_id: docId } } });
      return res.response.status === 404 ? null : (unwrap(res) as unknown as ReaderDoc);
    },
    // the menu beside the page usually knows it already
    placeholderData: () => qc.getQueryData<ReaderDoc[]>(["library", null])?.find((d) => d.id === docId),
    refetchInterval: (q) => (q.state.data && !["ready", "error"].includes(q.state.data.status) ? 2000 : false),
  });
  const d = doc.data, back = { to: "/library", label: t("back") }, says = d ? sayStep(step?.message ?? "", d.status as DocRow["status"], lib) : "";
  if (d?.status === "ready") return <Reader doc={d} />;
  const page = (title: string, body?: React.ReactNode) => <Page bar={<PageBar title={title} back={back} />}>{body}</Page>;
  if (d === null) return page(t("missingBar"), <Empty title={t("missing")} body={t("missingHelp")} action={<ToLibrary />} />);
  if (d?.status === "error") return page(d.title, (
    <div role="alert"><Empty title={t("unreadable")} body={sayError(d.error, lib)} action={<ToLibrary />} /></div>
  ));
  if (d) return page(d.title, (
    <div role="status"><Empty title={t("preparing")} body={t("preparingHelp")} action={<>
      <div className="mb-3 w-full space-y-2 text-[0.84375rem] leading-5"><p>{says}</p>{step && <ProgressBar value={step.value} label={says} />}</div>
      <ToLibrary quiet />
    </>} /></div>
  ));
  if (doc.isError) return page(t("notOpenBar"), <div role="alert"><Empty title={t("notOpen")} body={t("notOpenHelp")} action={<><Button onClick={() => void doc.refetch()}>{t("common:actions.retry")}</Button><ToLibrary quiet /></>} /></div>);
  return <Page flush bar={<PageBar title={t("notOpenBar")} back={back} />}><div className="min-h-0 flex-1 bg-desk"><OpeningSheet /></div></Page>;
}

/** A document of the library, to read: one bar, the document on its desk, and one panel beside it. */
function Reader({ doc }: { doc: ReaderDoc }) {
  const { t } = useTranslation("reader");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { rightPanelOpen, toggleRightPanel, openRightPanel } = useUi();
  const isPdf = doc.mime === "application/pdf", slides = !!doc.mime?.includes("presentationml"), paged = isPdf || slides;

  const chunks = useQuery({
    queryKey: ["chunks", doc.id],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/library/{doc_id}/chunks", { params: { path: { doc_id: doc.id } } })) as unknown as Chunk[],
  });
  const notes = useQuery({
    queryKey: ["annotations", doc.id],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/library/{doc_id}/annotations", { params: { path: { doc_id: doc.id } } })) as unknown as Annotation[],
  });
  const highlights = useHighlights(doc.id);

  // -- where in the document: the address says it, and follows ------------------------------------------------------
  const hl = params.get("hl"), cited = chunks.data?.find((c) => c.id === hl) ?? null;
  const [count, setCount] = useState<number | null>(null);
  const total = Math.max(count ?? doc.pages ?? 1, 1);
  const wanted = Math.min(Math.max(Number(params.get("page")) || (cited?.slide ?? cited?.page) || 1, 1), total);
  const [page, setPage] = useState(wanted);
  const [desk, setDesk] = useState<HTMLDivElement | null>(null);
  const pages = useRef<PagesHandle>(null), written = useRef(wanted), rest = useRef(0);
  const address = useCallback((n: number) => { written.current = n; setParams((old) => { const p = new URLSearchParams(old); p.set("page", String(n)); return p; }, { replace: true }); }, [setParams]);
  const go = useCallback((n: number, box?: number[]) => { window.clearTimeout(rest.current); setPage(n); address(n); if (isPdf) pages.current?.show(n, box); else desk?.scrollTo?.({ top: 0 }); }, [address, desk, isPdf]);
  /** Reading on moves the page; the address follows when the scrolling rests. */
  const reached = useCallback((n: number) => { setPage(n); window.clearTimeout(rest.current); rest.current = window.setTimeout(() => address(n), 250); }, [address]);
  useEffect(() => () => window.clearTimeout(rest.current), []);
  const citedBox = (n: number) => cited?.boxes.filter((b) => b.page === n).map((b) => b.box) ?? [];
  const unmark = () => setParams((old) => { const p = new URLSearchParams(old); p.delete("hl"); return p; }, { replace: true });
  const [asked, setAsked] = useState(0);
  const showCited = () => { const n = cited?.slide ?? cited?.page; setAsked((x) => x + 1); if (paged && n) go(n, citedBox(n)[0]); };
  // a link to another place in the document that is open
  const from = useRef(hl);
  useEffect(() => {
    if (from.current !== hl && cited) { from.current = hl; showCited(); } else if (wanted !== written.current) go(wanted);
  }, [wanted, hl, cited]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (desk) { desk.dataset.quiet = ""; desk.focus({ preventScroll: true }); } }, [desk]); // the keys scroll the document from the start

  // -- the pages of a PDF ---------------------------------------------------------------------------------------------
  const [zoom, setZoom] = useState<Zoom>({ fitted: true, larger: true, smaller: true });
  const [broken, setBroken] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const marks = useMemo(() => {
    const of = new Map<number, Mark[]>(), put = (n: number, m: Mark) => of.set(n, [...(of.get(n) ?? []), m]);
    for (const n of new Set(cited?.boxes.map((b) => b.page))) put(n, { id: "cited", rects: cited!.boxes.filter((b) => b.page === n).map((b) => b.box), color: null, chosen: false });
    for (const a of notes.data ?? []) if (a.page !== null) put(a.page, { id: a.id, rects: a.rects, color: HIGHLIGHT_COLORS[a.color] ?? HIGHLIGHT_COLORS.yellow!, chosen: a.id === chosen });
    return of;
  }, [cited, notes.data, chosen]);

  // -- selected words -------------------------------------------------------------------------------------------------
  const [picked, unpick] = usePicked(desk);
  const [said, setSaid] = useState("");
  const [unsaved, setUnsaved] = useState<NewMark[] | null>(null);
  const save = async (all: NewMark[]) => {
    const left = [...all];
    try { while (left.length) { await highlights.add({ ...left[0]!, note: "", color: "yellow" }); left.shift(); } setSaid(t("highlighted")); }
    catch { setUnsaved((was) => [...(was ?? []), ...left]); } // earlier ones that failed stay in line
  };
  const retry = () => { const all = unsaved ?? []; setUnsaved(null); void save(all); };
  const highlight = () => { if (!picked || !desk) return; const all = byPage(picked.range, desk); unpick(); desk.focus({ preventScroll: true }); setSaid(""); if (all.length) void save(all); };

  // -- the panel ------------------------------------------------------------------------------------------------------
  const [chosenTab, setTab] = useState<Tab | null>(null);
  const tab = chosenTab ?? (isPdf || notes.data?.length ? "notes" : "summary");
  const [passage, setPassage] = useState<Passage | null>(null);
  const wasOpen = useRef(true);
  const ask = (what: Passage["what"], keys: boolean) => {
    if (!picked) return;
    if (!passage || !rightPanelOpen) wasOpen.current = rightPanelOpen; // closing the answer goes back to this
    setPassage({ text: picked.text, what, keys }); openRightPanel(); unpick();
  };
  const closePassage = () => { setPassage(null); if (!wasOpen.current) toggleRightPanel(); desk?.focus({ preventScroll: true }); };
  /** Closed with the keyboard, the panel hands it to the button that opens it again. */
  const closePanel = (keys: boolean) => { toggleRightPanel(); if (keys) document.querySelector<HTMLElement>("[data-panel-toggle] button")?.focus({ preventScroll: true }); };
  const summary = useAnswer(), glossary = useAnswer({ keep: true });
  const [made, setMade] = useState<Made | null>(null);

  const ready = !hl || !chunks.isPending; // where to open is known
  const start = useRef({ page, box: undefined as number[] | undefined });
  start.current = { page, box: hl ? citedBox(page)[0] : undefined };
  const fail = useCallback(() => setBroken(true), []);
  const toNote = useCallback((a: Annotation) => { setChosen(a.id); go(a.page!, a.rects[0]); }, [go]);
  const reload = notes.refetch, again = useCallback(() => void reload(), [reload]);
  const bar = (
    <ReaderBar
      title={doc.title} pages={paged ? { page, total, slides, onGo: go, onLeave: () => desk?.focus({ preventScroll: true }) } : undefined} zoom={isPdf ? zoom : undefined} onZoom={(to) => pages.current?.zoom(to)}
      onShowMarked={cited ? showCited : undefined}
      onAsk={() => navigate(`/chat?mode=qa&doc=${doc.id}`)} panel={rightPanelOpen} onPanel={toggleRightPanel}
    />
  );
  return (
    <Page flush bar={bar} panel={(
      <ReaderPanel
        open={rightPanelOpen} docId={doc.id} page={paged ? page : null} slides={slides} tab={tab} onTab={setTab} passage={passage} onPassage={(p) => (p ? setPassage(p) : closePassage())} onClose={closePanel}
        summary={{ job: summary, made, onMade: setMade }} glossary={glossary} hasNotes={!!notes.data?.length}
        notes={<Notes all={notes.data} failed={notes.isError} onRetry={again} highlights={highlights} canHighlight={isPdf} chosen={chosen} onGo={paged ? toNote : undefined} />}
      />
    )}>
      {unsaved ? <Notice tone="danger" action={<><Button size="sm" variant="secondary" onClick={retry}>{t("common:actions.retry")}</Button><ToolButton icon={X} label={t("common:actions.close")} onClick={() => setUnsaved(null)} /></>}>{t("notHighlighted")}</Notice>
        : hl && chunks.data && !cited ? <Notice action={<ToolButton icon={X} label={t("common:actions.close")} onClick={unmark} />}>{t("citedGone")}</Notice>
        : hl && isPdf && chunks.isError && <Notice tone="danger" action={<><Button size="sm" variant="secondary" onClick={() => void chunks.refetch()}>{t("common:actions.retry")}</Button><ToolButton icon={X} label={t("common:actions.close")} onClick={unmark} /></>}>{t("citedFailed")}</Notice>}
      <div className="relative flex min-h-0 flex-1 flex-col bg-desk">
        {/* one box scrolls, whatever is in it; the keyboard scrolls it and selects in it */}
        <div ref={setDesk} tabIndex={0} role="region" aria-label={doc.title} aria-describedby="reader-keys" onMouseDown={() => setChosen(null)}
          onKeyDown={(e) => { if (e.key === "Escape" && picked) unpick(); else selectWithKeys(e); }} onBlur={(e) => { delete e.currentTarget.dataset.quiet; }}
          className={cn("sd-desk sd-inside min-h-0 flex-1 overflow-x-auto", isPdf ? "overflow-y-scroll" : "overflow-y-auto")}>
          {isPdf ? (broken ? <div role="alert"><Empty title={t("notOpen")} body={t("fileFailed")} action={<Button onClick={() => { setCount(null); setBroken(false); }}>{t("common:actions.retry")}</Button>} /></div> : <>
              {/* one sheet of blank paper until the pages are there, through all that is waited for: it does not start over */}
              {count === null && <OpeningSheet pdf later={page > 1} />}
              {ready && desk && <Suspense fallback={null}><PdfPages ref={pages} docId={doc.id} desk={desk} start={start} marks={marks} onCount={setCount} onPage={reached} onZoom={setZoom} onFail={fail} /></Suspense>}
            </>)
            : chunks.isError ? <div role="alert"><Empty title={t("notOpen")} body={t("textFailed")} action={<Button onClick={() => void chunks.refetch()}>{t("common:actions.retry")}</Button>} /></div>
            : !chunks.data ? <OpeningSheet />
            : slides ? <SlideSheet chunks={chunks.data} n={page} cited={cited?.id ?? null} asked={asked} />
            : <TextDocument chunks={chunks.data} cited={cited?.id ?? null} asked={asked} photo={!!doc.mime?.startsWith("image/")} />}
        </div>
        {picked && desk && <SelectionTools picked={picked} desk={desk} onHighlight={isPdf ? highlight : undefined} onExplain={(keys) => ask("explain", keys)} onSummarize={(keys) => ask("summarize", keys)} onClose={unpick} />}
        <span id="reader-keys" className="sr-only">{t("keys")}</span>
        <span role="status" className="sr-only">{said}</span>
      </div>
    </Page>
  );
}
