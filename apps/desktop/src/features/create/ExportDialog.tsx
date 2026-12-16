import { RichSelect, type RichOption } from "@/components/RichSelect";
import { Dialog } from "@/components/Dialog";
import { useQuery } from "@tanstack/react-query";
import { Check, Download, FileText, Lock, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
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
const NEW_THEMES = new Set(["editorial", "obsidian"]); // shipped most recently: flagged once so they are easy to find

// The exported page is a narrow reading column (46rem). In the preview it is enlarged to fill the stage; the file itself is untouched.
const PREVIEW_FIT = "<style>html{zoom:1.25}main{max-width:min(62rem,100%)!important}</style>";
const fitPreview = (html: string) => (html.includes("</head>") ? html.replace("</head>", `${PREVIEW_FIT}</head>`) : PREVIEW_FIT + html);

/** A small file icon with its extension on a coloured band. */
function FileThumb({ ext, color }: { ext: string; color: string }) {
  return (
    <span className="grid size-[46px] place-items-center rounded-[11px] bg-surface-3">
      <span className="flex h-[38px] w-[30px] flex-col overflow-hidden rounded-[5px] border border-border-strong bg-surface shadow-sm">
        <span className="flex-1" style={{ background: "repeating-linear-gradient(var(--border) 0 2px, transparent 2px 5px) 5px 6px / calc(100% - 10px) 66% no-repeat" }} />
        <span className="py-[1.5px] text-center text-[7.5px] font-bold leading-[10px] tracking-[.04em] text-white" style={{ background: color }}>{ext.toUpperCase()}</span>
      </span>
    </span>
  );
}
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
  const chosen = format ?? formats.data?.[0]?.key ?? null;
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

  const formatOptions: RichOption[] = (formats.data ?? []).map((f) => {
    const ext = f.ext.replace(/^\./, "");
    const thumb = <FileThumb ext={ext} color={FILE_COLOR[f.key] ?? "#5b6b66"} />;
    return { value: f.key, label: t(`export.formats.${f.key}`, { defaultValue: f.label }), hint: t(`export.formatHints.${f.key}`, { defaultValue: "" }) || undefined, thumb };
  });
  const themeOptions: RichOption[] = themeList.map((x) => ({
    value: x.id, label: t(`export.themes.${x.id}`, { defaultValue: x.name }), hint: t(`export.themeHints.${x.id}`, { defaultValue: x.bestFor }),
    badge: NEW_THEMES.has(x.id) ? t("export.new") : undefined,
    thumb: <ThemeThumb theme={x} slides={slides} />,
    triggerThumb: <span className="block w-[58px]"><ThemeThumb theme={x} slides={slides} /></span>,
  }));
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

      <div className="flex flex-wrap items-end gap-x-[18px] gap-y-3.5 border-b border-border px-6 pb-4 pt-3.5">
        <Field n="01" label={t("export.format")}>
          <RichSelect label={t("export.format")} value={chosen ?? ""} onChange={setFormat} options={formatOptions} disabled={running || formatOptions.length === 0} />
        </Field>
        <Field n="02" label={t("export.theme")}>
          <RichSelect
            label={t("export.theme")} value={themeId} onChange={setThemeId} options={themeOptions} layout="grid" columns={5} disabled={running || themeOptions.length === 0}
            head={<><b className="me-2 text-[11px] font-semibold uppercase tracking-[.14em] text-text-2">{t("export.themesCount", { count: themeOptions.length })}</b>{t("export.themeNote")}</>}
          />
        </Field>
        {!slides && (
          <Field n="03" label={t("export.citationStyle")}>
            <RichSelect label={t("export.citationStyle")} value={style} onChange={(v) => setStyle(v as Style | "")} options={styleOptions} disabled={running} />
          </Field>
        )}
      </div>

      <div className="relative min-h-0 flex-1 bg-surface-3">
        {previewError ? <p role="alert" className="p-4 text-sm text-danger">{t("export.previewError")}</p>
          : <iframe title={t("export.preview")} sandbox="" srcDoc={fitPreview(preview ?? "")} className="size-full bg-white" />}
      </div>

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

function Field({ n, label, children }: { n: string; label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 flex-[1_1_300px]">
      <div className="mb-2 flex items-baseline gap-2 text-[11px] font-semibold uppercase tracking-[.14em] text-muted"><i className="font-serif text-[13px] font-medium not-italic normal-case tracking-normal text-brass">{n}</i>{label}</div>
      {children}
    </div>
  );
}
