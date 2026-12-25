import { RichSelect, type RichOption } from "@/components/RichSelect";
import { cn } from "@/lib/cn";
import { Dialog } from "@/components/Dialog";
import { useQuery } from "@tanstack/react-query";
import { Check, Lock, PenLine, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ToolButton } from "@/components/tools";
import { Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import type { Document } from "@/lib/document";
import { useJob } from "@/lib/jobs";
import { saveExport } from "@/lib/saveExport";
import { useUi } from "@/stores/ui";
import { ThemeThumb, type ThemeInfo } from "./ThemeThumb";

interface FormatInfo { key: string; label: string; ext: string }
interface ExportResult { file: string; filename: string; bytes: number; format: string; warnings: string[] }
const STYLES = ["apa", "mla", "ieee", "harvard"] as const;
type Style = (typeof STYLES)[number];
const STYLE_SHORT: Record<Style | "", string> = { "": "(A, 2015)", apa: "(A, 2015)", mla: "(A 214)", ieee: "[1]", harvard: "(A, 2015)" };
const STYLE_SAMPLE: Record<Style | "", string> = {
  "": "Taiz, L., & Zeiger, E. (2015). Plant physiology…", apa: "Taiz, L., & Zeiger, E. (2015). Plant physiology…", mla: "Taiz, Lincoln, and Eduardo Zeiger. Plant Physiology…",
  ieee: "[1] L. Taiz and E. Zeiger, Plant Physiology…", harvard: "Taiz, L. and Zeiger, E. (2015) Plant physiology…",
};
const FILE_COLOR: Record<string, string> = { pdf: "#c0392b", docx: "#2b579a", pptx: "#c2512a", md: "#5b6b66", html: "#d9730d" };

// The exported page is a narrow reading column (46rem). In the preview it is enlarged to fill the stage; the file itself is untouched.
const PREVIEW_FIT = "<style>html{zoom:1.25}main{max-width:min(62rem,100%)!important}</style>";
// A PowerPoint or PDF of a deck holds only its slides: shown on the editor's desk, without the web page's title and notes.
const previewSlides = () => `<style>html,body{background:${getComputedStyle(document.documentElement).getPropertyValue("--desk") || "#e9ece7"}!important}.deck header.cover,.deck .notes{display:none!important}.deck main{padding-block:1.5rem!important}.deck .slide{max-width:min(60rem,max(28rem,calc((100vh - 3rem)*16/9)))!important;box-shadow:0 1px 3px rgb(0 0 0/.18),0 8px 28px rgb(0 0 0/.12)}</style>`;
const withStyle = (html: string, style: string) => (html.includes("</head>") ? html.replace("</head>", () => `${style}</head>`) : style + html);

/** The format the document is most likely to want: a deck goes to PowerPoint, anything else to Word. */
const suggestedFormat = (kind: string, keys: string[]) => keys.find((k) => k === (kind === "slides" ? "pptx" : "docx")) ?? null;

/** The deck's own theme may be far along the row. */
const showTheme = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: "nearest", inline: "center" });

const CiteThumb = ({ text }: { text: string }) => (
  <span className="grid size-[46px] w-[66px] place-items-center rounded-[11px] bg-surface-3 font-serif text-[0.75rem] font-medium whitespace-nowrap text-text" dir="ltr">{text}</span>
);

/** Pick a format and a theme, see the result live, export, then save it where you want.
 *  Changing the theme only re-renders: it never calls the AI (PRODUCT 4.1). */
export function ExportDialog({ doc, onClose }: { doc: Document; onClose: () => void }) {
  const { t } = useTranslation("create");
  const slides = doc.kind === "slides";
  const [format, setFormat] = useState<string | null>(null);
  const [themeId, setThemeId] = useState(doc.themeId);
  const [style, setStyle] = useState<Style | "">("");
  const [saved, setSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const job = useJob();

  const themes = useQuery({ queryKey: ["themes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/themes")) as unknown as ThemeInfo[] });
  const formats = useQuery({
    queryKey: ["export-formats", doc.kind],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/export/formats", { params: { query: { kind: doc.kind } } })) as unknown as FormatInfo[],
  });
  const suggested = suggestedFormat(doc.kind, (formats.data ?? []).map((f) => f.key));
  const { exportFormats, setExportFormat } = useUi();
  const last = formats.data?.find((f) => f.key === exportFormats[doc.kind])?.key; // the format of the last export
  const chosen = format ?? last ?? suggested ?? formats.data?.[0]?.key ?? null;
  const inOther = !slides && !!chosen && chosen !== "html" && chosen !== "md"; // a document's pages are cut differently in the file
  const themeList = (themes.data ?? []).filter((x) => x.kinds.length === 0 || x.kinds.includes(doc.kind) || x.id === doc.themeId);

  // Live preview: fetched with the auth header (an iframe src can't send one) and shown sandboxed.
  const [preview, setPreview] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [round, setRound] = useState(0);
  const unwritten = slides ? doc.sections.filter((x) => x.status === "outline" && x.blocks.length === 0).length : 0;
  useEffect(() => {
    let live = true;
    setPreviewError(false);
    void (async () => {
      try {
        const res = await (await api()).GET("/api/v1/documents/{doc_id}/preview", {
          params: { path: { doc_id: doc.id }, query: { theme_id: themeId, citation_style: style || undefined } }, parseAs: "text",
        });
        if (!live) return;
        if (res.error !== undefined || typeof res.data !== "string") setPreviewError(true);
        else setPreview(res.data);
      } catch { if (live) setPreviewError(true); }
    })();
    return () => { live = false; };
  }, [doc.id, themeId, style, round]);

  const result = job.state.status === "done" ? (job.state.result as ExportResult | null) : null;
  const running = job.state.status === "running";

  const start = async () => {
    if (!chosen) return;
    setSaved(null); setSaveError(null); setExportFormat(doc.kind, chosen);
    await job.run(async () => unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/export", {
      params: { path: { doc_id: doc.id } },
      body: { format: chosen, theme_id: themeId, citation_style: style || null, version: null, branch: "main" },
    })).jobId);
  };

  const save = async (r: ExportResult) => {
    setSaveError(null);
    try {
      const where = await saveExport(r.file, r.filename, r.format);
      if (where) setSaved(where);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  };

  const styleOptions: RichOption[] = (["", ...STYLES] as const).map((s) => ({
    value: s, label: s === "" ? t("export.styleDefault") : t(`export.styles.${s}`), hint: t(`export.styleHints.${s === "" ? "default" : s}`),
    sample: STYLE_SAMPLE[s], thumb: <CiteThumb text={STYLE_SHORT[s]} />,
  }));

  return (
    <Dialog label={t("export.title")} onClose={onClose} className="sd-rise relative flex h-[min(64rem,100%)] w-[min(94rem,100%)] flex-col overflow-hidden rounded-2xl bg-surface shadow-float">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border pe-3 ps-6">
        <h2 className="title-serif text-[1.3125rem] leading-none">{t("export.title")}</h2>
        <span dir="auto" className="min-w-0 truncate text-[0.84375rem] text-muted">{doc.title}</span>
        <span className="ms-auto" /><ToolButton icon={X} label={t("export.close")} onClick={onClose} />
      </header>
      {unwritten > 0 && <p role="note" className="flex shrink-0 items-center gap-2.5 bg-brass-wash px-6 py-2 text-[0.84375rem] leading-5"><PenLine aria-hidden className="size-4 shrink-0 text-brass-ink" />{t("export.unwritten", { count: unwritten })}</p>}

      <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-border bg-surface px-6 py-2">
        <div role="radiogroup" aria-label={t("export.format")} className="flex gap-0.5 rounded-tool bg-desk p-0.5">
          {(formats.data ?? []).map((f) => {
            const on = f.key === chosen;
            return (
              <button key={f.key} type="button" role="radio" aria-checked={on} disabled={running} onClick={() => setFormat(f.key)}
                className={cn("flex h-7 items-center gap-2 whitespace-nowrap rounded-[5px] px-3 text-[0.8125rem] font-medium disabled:opacity-60", on ? "bg-surface text-text shadow-raised" : "text-muted hover:text-text")}>
                <span aria-hidden className="size-2 rounded-[2px]" style={{ background: FILE_COLOR[f.key] ?? "#5b6b66" }} />
                {t(`export.formats.${f.key}`, { defaultValue: f.label })}
                {f.key === suggested && <span className="text-[0.71875rem] font-normal text-ok">{t("export.suggested")}</span>}
              </button>
            );
          })}
        </div>
        {chosen !== "md" && themeList.length > 0 && (
          <div role="radiogroup" aria-label={t("export.theme")} className="flex min-w-[min(420px,100%)] flex-1 gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:thin]">
            {themeList.map((x) => {
              const on = x.id === themeId;
              const name = t(`export.themes.${x.id}`, { defaultValue: x.name });
              return (
                <button key={x.id} ref={on && x.id === doc.themeId ? showTheme : undefined} type="button" role="radio" aria-checked={on} aria-label={name} title={t(`export.themeHints.${x.id}`, { defaultValue: x.bestFor })} disabled={running} onClick={() => setThemeId(x.id)}
                  className={cn("w-[88px] shrink-0 rounded-lg border-2 p-0.5 text-center disabled:opacity-60", on ? "border-brass" : "border-transparent hover:border-border-strong")}>
                  <ThemeThumb theme={x} slides={slides} />
                  <span className="mt-0.5 block truncate text-[0.71875rem] text-text-2" aria-hidden>{name}</span>
                </button>
              );
            })}
          </div>
        )}
        {!slides && (
          <div className="ms-auto min-w-[15rem] max-w-[22rem] flex-[0_1_20rem]">
            <RichSelect label={t("export.citationStyle")} value={style} onChange={(v) => setStyle(v as Style | "")} options={styleOptions} disabled={running} />
          </div>
        )}
      </div>

      <div className="relative min-h-0 flex-1 bg-desk">
        {previewError ? <div role="alert" className="grid size-full place-items-center p-6 text-center text-[0.875rem]"><div className="space-y-3"><p>{t("export.previewError")}</p><Button size="sm" variant="secondary" onClick={() => setRound((n) => n + 1)}>{t("slide.tryAgain")}</Button></div></div>
          : preview === null ? <div role="status" className="grid size-full place-items-center overflow-hidden [container-type:size]"><span className="text-[0.84375rem] text-muted [grid-area:1/1] z-[1]">{t("export.previewLoading")}</span><i aria-hidden className={cn("block bg-surface shadow-raised [grid-area:1/1]", slides ? "aspect-video w-[min(90cqw,150cqh,60rem)]" : "h-[92cqh] w-[min(90cqw,46rem)]")} /></div>
          : <iframe title={t("export.preview")} sandbox="" srcDoc={slides ? (chosen === "html" ? preview : withStyle(preview, previewSlides())) : withStyle(preview, PREVIEW_FIT)} className={cn("size-full", slides ? "bg-desk" : "bg-white")} />}
      </div>

      {inOther && <p className="shrink-0 border-t border-border bg-surface px-6 pt-2 text-[0.78125rem] text-muted">{t("export.previewNote")}</p>}
      <footer className={cn("flex min-h-[60px] shrink-0 flex-wrap items-center gap-x-5 gap-y-2 bg-surface px-6 py-2.5", !inOther && "border-t border-border")}>
        {running ? (
          <div role="status" aria-live="polite" className="min-w-[min(27rem,40vw)] space-y-1.5 text-sm"><p>{job.state.message || t("export.working")}</p><ProgressBar value={job.state.progress} label={t("export.working")} /></div>
        ) : result ? (
          <div role="status" className="flex min-w-0 items-center gap-3.5 text-sm">
            <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-ok-wash text-ok"><Check className="size-[17px]" strokeWidth={2.2} /></span>
            <div className="min-w-0 leading-snug">
              <p className="font-medium">{t("export.ready", { name: result.filename })}</p>
              {result.warnings.map((w) => <p key={w} className="flex gap-1.5 text-[0.8125rem] text-muted"><TriangleAlert aria-hidden className="mt-[3px] size-3.5 shrink-0 text-brass-ink" />{w}</p>)}
              {saved && <p className="text-muted">{t("export.saved", { where: saved })}</p>}
            </div>
          </div>
        ) : (
          <p className="flex items-center gap-2.5 text-[0.84375rem] text-text-2"><Lock aria-hidden className="size-4 text-brass" />{t("export.privacy")}</p>
        )}
        {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("export.failed", { error: job.state.error ?? "" })}</p>}
        {saveError && <p role="alert" className="text-sm text-danger">{t("export.failed", { error: saveError })}</p>}
        <div className="ms-auto flex items-center gap-2.5">
          <Button variant="ghost" onClick={onClose}>{t("export.close")}</Button>
          <Button disabled={!chosen || running} onClick={() => void start()} variant={result ? "secondary" : "primary"}>{t("export.start")}</Button>
          {result && <Button onClick={() => void save(result)}>{t("export.save")}</Button>}
        </div>
      </footer>
    </Dialog>
  );
}
