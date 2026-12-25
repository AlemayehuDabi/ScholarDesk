import { ArrowLeft, ChevronLeft, ChevronRight, MessageSquare, MoveHorizontal, PanelRight, TextQuote, ZoomIn, ZoomOut } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Tip, ToolButton, ToolSeparator } from "@/components/tools";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Zoom } from "./PdfPages";

/** Digits of the keyboards this app is used with (Arabic, Persian, Hindi) as 0 to 9; anything else is dropped. */
const digits = (s: string) => s.replace(/[٠-٩۰-۹०-९]/g, (d) => String(d.charCodeAt(0) - (d >= "०" ? 0x966 : d >= "۰" ? 0x6f0 : 0x660))).replace(/\D/g, "");

interface Pages { page: number; total: number; slides: boolean; onGo: (n: number) => void; /** Escape in the number: the keyboard goes back to the document. */ onLeave: () => void }
/** Where you are, and a field to go elsewhere: the number is typed and Enter goes there; Escape leaves it as it was. */
function PageControls({ page, total, slides, onGo, onLeave }: Pages) {
  const { t } = useTranslation("reader");
  const [typed, setTyped] = useState<string | null>(null), left = useRef(false);
  const go = () => {
    const n = left.current ? 0 : Number(typed);
    left.current = false; setTyped(null);
    if (n >= 1 && Math.min(n, total) !== page) onGo(Math.min(n, total));
  };
  return (
    <div role="group" aria-label={t(slides ? "slide" : "page")} className="flex items-center gap-1">
      <ToolButton icon={ChevronLeft} label={t(slides ? "prevSlide" : "prevPage")} aria-disabled={page <= 1} onClick={() => { if (page > 1) onGo(page - 1); }} className="rtl:[&_svg]:scale-x-[-1]" />
      <input
        inputMode="numeric" autoComplete="off" aria-label={t(slides ? "slide" : "page")} value={typed ?? page} style={{ width: `calc(${Math.max(2, String(total).length)}ch + 18px)` }}
        onFocus={(e) => e.target.select()} onChange={(e) => setTyped(digits(e.target.value).slice(0, 6))} onBlur={go}
        onKeyDown={(e) => { if (e.key === "Enter") { go(); e.currentTarget.select(); } if (e.key === "Escape") { left.current = true; onLeave(); } }}
        className="h-7 rounded-tool border border-border-strong bg-surface text-center text-[0.8125rem] tabular-nums"
      />
      <span aria-hidden className="whitespace-nowrap px-1 text-[0.8125rem] tabular-nums text-muted">{t("of", { total })}</span>
      <ToolButton icon={ChevronRight} label={t(slides ? "nextSlide" : "nextPage")} aria-disabled={page >= total} onClick={() => { if (page < total) onGo(page + 1); }} className="rtl:[&_svg]:scale-x-[-1]" />
      <span role="status" className="sr-only">{t(slides ? "slideOf" : "pageOf", { n: page, total })}</span>
    </div>
  );
}

const BACK = "-ms-3 grid size-tool place-items-center rounded-tool text-muted hover:bg-fill hover:text-text";
const BackArrow = () => <ArrowLeft aria-hidden className="size-4 rtl:scale-x-[-1]" />;

/** The one bar of the reader: the way back and the title, where you are in the document, its size, and what to do with it. */
export function ReaderBar({ title, pages, onShowMarked, zoom, onZoom, onAsk, panel, onPanel }: {
  title: string;
  /** Only for documents with pages or slides. */
  pages?: Pages;
  /** Only when the address names a passage that is in the document. */
  onShowMarked?: () => void;
  /** Only for pages that can be drawn larger and smaller. */
  zoom?: Zoom; onZoom: (to: "in" | "out" | "fit") => void;
  onAsk: () => void;
  panel: boolean; onPanel: () => void;
}) {
  const { t } = useTranslation("reader");
  const navigate = useNavigate(), location = useLocation();
  // Back to where the person came from (a quiz result, a chat, a search), or to the library when they started here.
  // Read once: moving through the pages rewrites the address.
  const [came] = useState(() => location.key !== "default");
  return (
    <header className="grid h-bar shrink-0 items-center border-b border-border bg-surface pe-3 ps-5 [container-type:inline-size]">
      <div className={cn("grid items-center gap-3", pages || onShowMarked ? "grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)]" : "grid-cols-[minmax(0,1fr)_auto]")}>
        <div className="flex min-w-0 items-center gap-2">
          {came
            ? <Tip label={t("common:actions.back")}><button type="button" onClick={() => navigate(-1)} aria-label={t("common:actions.back")} className={BACK}><BackArrow /></button></Tip>
            : <Tip label={t("back")}><Link to="/library" aria-label={t("back")} className={BACK}><BackArrow /></Link></Tip>}
          <h1 dir="auto" title={title} className="title-serif min-w-0 truncate text-[1.1875rem] leading-6">{title}</h1>
        </div>
        {(pages || onShowMarked) && (
          <div className="flex items-center gap-3">
            {pages && <PageControls {...pages} />}
            {onShowMarked && (
              <Tip label={t("showMarked")}>
                <button type="button" aria-label={t("showMarked")} onClick={onShowMarked} className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-tool bg-brass-wash px-2 text-[0.8125rem] font-medium text-brass-ink hover:ring-1 hover:ring-brass-rule [&_svg]:size-4">
                  <TextQuote aria-hidden className="rtl:scale-x-[-1]" /><span className={pages ? "@max-[61.25rem]:hidden" : "@max-[43.75rem]:hidden"}>{t("markedPassage")}</span>
                </button>
              </Tip>
            )}
          </div>
        )}
        <div className="flex items-center justify-end gap-1">
          {zoom && <>
            <ToolButton icon={ZoomOut} label={t("zoomOut")} disabled={!zoom.smaller} onClick={() => onZoom("out")} />
            <ToolButton icon={MoveHorizontal} label={t("fit")} pressed={zoom.fitted} onClick={() => onZoom("fit")} />
            <ToolButton icon={ZoomIn} label={t("zoomIn")} disabled={!zoom.larger} onClick={() => onZoom("in")} />
            <ToolSeparator />
          </>}
          <Tip label={t("ask")}><Button variant="secondary" aria-label={t("ask")} className="rounded-tool px-3 text-[0.8125rem] @max-[56.25rem]:w-tool @max-[56.25rem]:px-0" onClick={onAsk}><MessageSquare aria-hidden /><span className="@max-[56.25rem]:hidden">{t("ask")}</span></Button></Tip>
          <span data-panel-toggle className="contents"><ToolButton icon={PanelRight} label={t("aidsOpen")} pressed={panel} onClick={onPanel} className="rtl:[&_svg]:scale-x-[-1]" /></span>
        </div>
      </div>
    </header>
  );
}
