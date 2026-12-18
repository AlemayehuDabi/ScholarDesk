import { RichSelect, type RichOption } from "@/components/RichSelect";
import { cn } from "@/lib/cn";
import { Dialog } from "@/components/Dialog";
import { useQuery } from "@tanstack/react-query";
import { Check, Download, FileText, Lock, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import type { Document } from "@/lib/document";
import { useJob } from "@/lib/jobs";
import { saveExport } from "@/lib/saveExport";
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
// A slide deck is already laid out as a wide column of 16:9 slides, so only documents are enlarged.
const fitPreview = (html: string, slides: boolean) => (slides ? html : html.includes("</head>") ? html.replace("</head>", `${PREVIEW_FIT}</head>`) : PREVIEW_FIT + html);

/** The format the document is most likely to want: a deck goes to PowerPoint, anything else to Word. */
const suggestedFormat = (kind: string, keys: string[]) => keys.find((k) => k === (kind === "slides" ? "pptx" : "docx")) ?? null;

const CiteThumb = ({ text }: { text: string }) => (
  <span className="grid size-[46px] w-[66px] place-items-center rounded-[11px] bg-surface-3 font-serif text-[12px] font-medium whitespace-nowrap text-text" dir="ltr">{text}</span>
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
  const chosen = format ?? suggested ?? formats.data?.[0]?.key ?? null;
  const themeList = (themes.data ?? []).filter((x) => x.kinds.length === 0 || x.kinds.includes(doc.kind) || x.id === doc.themeId);

  // Live preview: fetched with the auth header (an iframe src can't send one) and shown sandboxed.
  const [preview, setPreview] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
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
  }, [doc.id, themeId, style]);

  const result = job.state.status === "done" ? (job.state.result as ExportResult | null) : null;
  const running = job.state.status === "running";

  const start = async () => {
    if (!chosen) return;
    setSaved(null); setSaveError(null);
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
    <Dialog label={t("export.title")} onClose={onClose} className="sd-rise relative flex h-[min(64rem,100%)] w-[min(94rem,100%)] flex-col overflow-hidden rounded-[22px] bg-surface shadow-float">
      <header className="flex items-center gap-4 border-b border-border px-6 py-4">
        <span className="grid size-9 place-items-center rounded-[11px] bg-binding text-[#e9d9ae]" aria-hidden><Download className="size-5" strokeWidth={1.7} /></span>
        <h2 className="title-serif text-[1.75rem] leading-none">{t("export.title")}</h2>
        <span className="flex min-w-0 max-w-[28rem] items-center gap-2 rounded-full border border-border bg-surface-2 py-1.5 ps-2.5 pe-3 text-[13px] text-text-2">
          <FileText aria-hidden className="size-[15px] shrink-0 text-muted" /><span className="truncate">{doc.title}</span>
        </span>
        <button type="button" onClick={onClose} aria-label={t("export.close")} className="ms-auto grid size-9 place-items-center rounded-[11px] text-muted hover:bg-surface-2 hover:text-text"><X aria-hidden className="size-[18px]" /></button>
      </header>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border bg-bg px-6 py-3">
        <div role="radiogroup" aria-label={t("export.format")} className="flex gap-1 rounded-[11px] bg-surface-3 p-1">
          {(formats.data ?? []).map((f) => {
            const on = f.key === chosen;
            return (
              <button key={f.key} type="button" role="radio" aria-checked={on} disabled={running} onClick={() => setFormat(f.key)}
                className={cn("flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm disabled:opacity-60", on ? "bg-surface font-medium shadow-raised" : "text-text-2 hover:text-text")}>
                <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: FILE_COLOR[f.key] ?? "#5b6b66" }} />
                {t(`export.formats.${f.key}`, { defaultValue: f.label })}
                {f.key === suggested && <span className="rounded-full bg-ok-wash px-2 py-px text-[10.5px] font-semibold text-ok">{t("export.suggested")}</span>}
              </button>
            );
          })}
        </div>
        {chosen !== "md" && themeList.length > 0 && (
          <div role="radiogroup" aria-label={t("export.theme")} className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-0.5">
            {themeList.map((x) => {
              const on = x.id === themeId;
              const name = t(`export.themes.${x.id}`, { defaultValue: x.name });
              return (
                <button key={x.id} type="button" role="radio" aria-checked={on} aria-label={name} title={t(`export.themeHints.${x.id}`, { defaultValue: x.bestFor })} disabled={running} onClick={() => setThemeId(x.id)}
                  className={cn("w-[88px] shrink-0 rounded-lg border-2 p-0.5 text-center disabled:opacity-60", on ? "border-brass" : "border-transparent hover:border-border-strong")}>
                  <ThemeThumb theme={x} slides={slides} />
                  <span className="mt-0.5 block truncate text-[11.5px] text-text-2" aria-hidden>{name}</span>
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

      <div className="relative min-h-0 flex-1 bg-surface-3">
        {previewError ? <p role="alert" className="p-4 text-sm text-danger">{t("export.previewError")}</p>
          : <iframe title={t("export.preview")} sandbox="" srcDoc={fitPreview(preview ?? "", slides)} className="size-full bg-white" />}
      </div>

      {chosen && chosen !== "html" && chosen !== "md" && <p className="border-t border-border bg-surface-2 px-6 py-1.5 text-[12.5px] text-muted">{t("export.previewNote")}</p>}
      <footer className="flex min-h-[72px] flex-wrap items-center gap-x-5 gap-y-2 border-t border-border bg-surface px-6 py-3">
        {running ? (
          <div role="status" aria-live="polite" className="min-w-[min(27rem,40vw)] space-y-1.5 text-sm"><p>{job.state.message || t("export.working")}</p><ProgressBar value={job.state.progress} label={t("export.working")} /></div>
        ) : result ? (
          <div role="status" className="flex min-w-0 items-center gap-3.5 text-sm">
            <span aria-hidden className="grid size-[38px] shrink-0 place-items-center rounded-full bg-ok-wash text-ok"><Check className="size-[17px]" strokeWidth={2.2} /></span>
            <div className="min-w-0 leading-snug">
              <p className="font-medium">{t("export.ready", { name: result.filename })}</p>
              {result.warnings.map((w) => <p key={w} className="text-muted">⚠ {w}</p>)}
              {saved && <p className="text-muted">{t("export.saved", { where: saved })}</p>}
            </div>
          </div>
        ) : (
          <p className="flex items-center gap-2.5 text-[13.5px] text-text-2"><Lock aria-hidden className="size-4 text-brass" />{t("export.privacy")}</p>
        )}
        {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("export.failed", { error: job.state.error ?? "" })}</p>}
        {saveError && <p role="alert" className="text-sm text-danger">{t("export.failed", { error: saveError })}</p>}
        <div className="ms-auto flex items-center gap-2.5">
          <Button variant="ghost" onClick={onClose}>{t("export.close")}</Button>
          {result && <Button variant="secondary" onClick={() => void save(result)}>{t("export.save")}</Button>}
          <Button disabled={!chosen || running} onClick={() => void start()} variant={result ? "secondary" : "primary"}>{t("export.start")}</Button>
        </div>
      </footer>
    </Dialog>
  );
}
