import { FileUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "@/components/Dialog";
import { Segmented, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import type { Document } from "@/lib/document";
import { OneSlide } from "./slides/OneSlide";
import type { ChartKind, DataKind } from "./useDocumentSession";

const KINDS = ["table", "bar", "line", "pie", "scatter"] as const;
type Kind = (typeof KINDS)[number];
const as = (k: Kind): [DataKind, ChartKind] => (k === "table" ? ["table", "bar"] : ["chart", k]);

/** Paste rows from a spreadsheet or open a CSV file to insert a table or chart (PRODUCT 4.1). For a slide, the slide
 *  itself shows next to the rows how it will look; nothing is saved until it is inserted. */
export function DataDialog({ onInsert, onClose, error, slide }: {
  onInsert: (kind: DataKind, text: string, chartType: ChartKind) => void;
  onClose: () => void;
  error: string | null;
  slide?: { index: number; doc: Document; sheet: { background: string; color: string }; attempt: (kind: DataKind, text: string, chartType: ChartKind) => Promise<Document | string> };
}) {
  const { t } = useTranslation("create");
  const [kind, setKind] = useState<Kind>("table");
  const [text, setText] = useState("");
  const [tried, setTried] = useState<{ doc: Document | null; problem: string | null }>({ doc: null, problem: null });
  const file = useRef<HTMLInputElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const attempt = useRef(slide?.attempt);
  attempt.current = slide?.attempt;
  const previews = !!slide;
  useEffect(() => { // shortly after the typing stops
    if (!previews) return;
    if (!/\S.*\n.*\S/s.test(text)) { // a header alone is only a beginning
      setTried({ doc: null, problem: null });
      return;
    }
    let live = true;
    const id = setTimeout(() => void attempt.current?.(as(kind)[0], text, as(kind)[1]).then((r) => { if (live) setTried(typeof r === "string" ? { doc: null, problem: r } : { doc: r, problem: null }); }), 250);
    return () => { live = false; clearTimeout(id); };
  }, [previews, text, kind]);
  const problem = error ?? tried.problem;
  const read = async (f: File | undefined) => { if (f) { setText((await f.text()).replace(/^\ufeff/, "").slice(0, 200_000)); box.current?.focus(); } };
  return (
    <Dialog label={t("editor.dataTitle")} onClose={onClose} className={`sd-rise flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-surface shadow-float ${slide ? "max-w-[920px]" : "max-w-lg"}`}>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border pe-3 ps-5"><h2 className="title-serif text-[1.3125rem] leading-none">{t("editor.dataTitle")}</h2><span className="ms-auto" /><ToolButton icon={X} label={t("export.close")} onClick={onClose} /></header>
      <div className={`grid min-h-0 gap-5 overflow-y-auto p-5 ${slide ? "grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" : ""}`}>
        <div className="flex min-w-0 flex-col gap-3">
          <Segmented label={t("editor.dataAs")} value={kind} onChange={setKind} className="w-full [&_button]:px-1.5" options={KINDS.map((k) => ({ value: k, label: k === "table" ? t("editor.dataAsTable") : t(`block.chart_${k}`) }))} />
          <textarea ref={box} autoFocus aria-label={t("editor.dataLabel")} aria-describedby="data-help" aria-invalid={problem ? true : undefined} rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("editor.dataPlaceholder")} wrap="off" className="min-h-[150px] w-full flex-1 resize-none rounded-lg border border-border-strong bg-surface p-3 font-mono text-[0.8125rem] leading-5" dir="ltr" />
          <div className="flex items-start gap-3"><p id="data-help" className="min-w-0 flex-1 text-[0.78125rem] leading-[1.125rem] text-muted">{t("editor.dataHelp")}</p>
            <Button size="sm" variant="secondary" onClick={() => file.current?.click()}><FileUp aria-hidden />{t("editor.dataFile")}</Button></div>
          <input ref={file} type="file" hidden accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" aria-label={t("editor.dataFile")} onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
          {problem && <p role="alert" className="text-[0.8125rem] leading-[1.125rem] text-danger">{problem}</p>}
        </div>
        {slide && (
          <div className="min-w-0 rounded-lg bg-desk p-4">
            <div className="rounded-[3px] shadow-raised"><OneSlide doc={tried.doc ?? slide.doc} index={slide.index} label={t("export.preview")} sheet={slide.sheet} /></div>
            <p className="mt-3 text-center text-[0.78125rem] leading-[1.125rem] text-muted">{t(tried.doc ? "editor.dataPreview" : "editor.dataPreviewEmpty")}</p>
          </div>
        )}
      </div>
      <footer className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-3">
        <Button variant="ghost" onClick={onClose}>{t("editor.dataCancel")}</Button>
        <Button disabled={!text.trim() || !!tried.problem} onClick={() => onInsert(as(kind)[0], text, as(kind)[1])}>{t(kind === "table" ? "editor.dataInsertTable" : "editor.dataInsertChart")}</Button>
      </footer>
    </Dialog>
  );
}
