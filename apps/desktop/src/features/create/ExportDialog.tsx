import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { getBackendInfo, isTauri } from "@/lib/backend";
import type { Document } from "@/lib/document";
import { useJob } from "@/lib/jobs";
import { pickSavePath } from "@/lib/platform";

export interface ThemeInfo {
  id: string; name: string; description: string; bestFor: string; kinds: string[];
  colors: { bg: string; text: string; accent: string; heading: string; chart: string[] };
  slides: { bg: string; text: string; title: string; accent: string; titleBlock: boolean };
  fonts: { body: string; heading: string };
}
interface FormatInfo { key: string; label: string; ext: string }
interface ExportResult { file: string; filename: string; bytes: number; format: string; warnings: string[] }
const STYLES = ["apa", "mla", "ieee", "harvard"] as const;
type Style = (typeof STYLES)[number];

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
      const { baseUrl, token } = await getBackendInfo();
      if (isTauri()) {
        const dest = await pickSavePath(r.filename, r.format);
        if (!dest) return; // cancelled
        const res = await (await api()).POST("/api/v1/exports/{name}/copy", { params: { path: { name: r.file } }, body: { dest } });
        unwrap(res);
        setSaved(dest);
        return;
      }
      const res = await fetch(`${baseUrl}/api/v1/exports/${encodeURIComponent(r.file)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document_().createElement("a");
      a.href = url; a.download = r.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setSaved(r.filename);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t("export.title")} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-full w-full max-w-5xl flex-col gap-3 overflow-y-auto rounded-xl border border-border bg-surface p-5 shadow-xl md:flex-row">
        <div className="w-full space-y-4 md:w-80 md:shrink-0">
          <h2 className="text-lg font-semibold">{t("export.title")}</h2>

          <fieldset>
            <legend className="mb-1 text-sm font-medium">{t("export.format")}</legend>
            <div role="radiogroup" aria-label={t("export.format")} className="flex flex-wrap gap-2">
              {(formats.data ?? []).map((f) => (
                <Button key={f.key} role="radio" aria-checked={chosen === f.key} size="sm" variant={chosen === f.key ? "primary" : "secondary"} disabled={running} onClick={() => setFormat(f.key)}>{t(`export.formats.${f.key}`, { defaultValue: f.label })}</Button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-1 text-sm font-medium">{t("export.theme")}</legend>
            <div role="radiogroup" aria-label={t("export.theme")} className="grid grid-cols-2 gap-2">
              {themeList.map((x) => (
                <button key={x.id} type="button" role="radio" aria-checked={themeId === x.id} disabled={running} onClick={() => setThemeId(x.id)}
                  className={`rounded-md border p-2 text-start text-sm ${themeId === x.id ? "border-accent ring-2 ring-accent" : "border-border"}`}>
                  <span className="mb-1 flex h-5 overflow-hidden rounded border border-border" aria-hidden>
                    {[x.colors.bg, x.colors.accent, x.colors.heading, ...x.colors.chart.slice(0, 2)].map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}
                  </span>
                  {t(`export.themes.${x.id}`, { defaultValue: x.name })}
                </button>
              ))}
            </div>
          </fieldset>

          {!slides && (
            <label className="block text-sm"><span className="mb-1 block font-medium">{t("export.citationStyle")}</span>
              <select disabled={running} value={style} onChange={(e) => setStyle(e.target.value as Style | "")} className="w-full rounded-md border border-border bg-bg px-2 py-2 text-sm">
                <option value="">{t("export.styleDefault")}</option>
                {STYLES.map((s) => <option key={s} value={s}>{t(`export.styles.${s}`)}</option>)}
              </select></label>
          )}

          {running && <div role="status" aria-live="polite" className="space-y-1 text-sm"><p>{job.state.message || t("export.working")}</p><ProgressBar value={job.state.progress} label={t("export.working")} /></div>}
          {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("export.failed", { error: job.state.error ?? "" })}</p>}
          {result && (
            <div role="status" className="space-y-2 rounded-md border border-border bg-surface-2 p-3 text-sm">
              <p className="font-medium">{t("export.ready", { name: result.filename })}</p>
              {result.warnings.map((w) => <p key={w} className="text-muted">⚠ {w}</p>)}
              <Button size="sm" onClick={() => void save(result)}>{t("export.save")}</Button>
              {saved && <p className="text-muted">{t("export.saved", { where: saved })}</p>}
              {saveError && <p role="alert" className="text-danger">{t("export.failed", { error: saveError })}</p>}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>{t("export.close")}</Button>
            <Button disabled={!chosen || running} onClick={() => void start()}>{t("export.start")}</Button>
          </div>
        </div>

        <div className="min-h-64 flex-1 overflow-hidden rounded-md border border-border bg-bg">
          {previewError ? <p role="alert" className="p-4 text-sm text-danger">{t("export.previewError")}</p>
            : <iframe title={t("export.preview")} sandbox="" srcDoc={preview ?? ""} className="h-full min-h-[60vh] w-full bg-white" />}
        </div>
      </div>
    </div>
  );
}

const document_ = (): globalThis.Document => globalThis.document;
