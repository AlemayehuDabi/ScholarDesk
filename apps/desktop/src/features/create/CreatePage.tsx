import { useQueryClient } from "@tanstack/react-query";
import { FileText, Presentation, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { NumberField } from "@/components/NumberField";
import { Button, PageHeader, SectionHead } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { DocSettings } from "@/lib/document";
import { useDocs } from "../library/hooks";
import { useDocuments, useTemplates, type TemplateInfo } from "./hooks";

const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const sel = "h-9 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm";
const field = "h-9 rounded-lg border border-border-strong bg-surface px-3";

export function CreatePage() {
  const { t } = useTranslation("create");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const templates = useTemplates();
  const documents = useDocuments();
  const library = useDocs(null);
  const [mode, setMode] = useState<"document" | "presentation">("document");
  const [tpl, setTpl] = useState<TemplateInfo | null>(null);
  const [prompt, setPrompt] = useState("");
  const [sources, setSources] = useState<string[]>([]);
  const [settings, setSettings] = useState<DocSettings>({ tone: "neutral", readingLevel: "undergrad", targetWords: 1200, slideCount: 10 });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slides = mode === "presentation";
  const visible = (templates.data ?? []).filter((x) => (x.kind === "slides") === slides);
  const ready = (library.data ?? []).filter((d) => d.status === "ready");
  const pick = (x: TemplateInfo | null) => { setTpl(x); if (x) setSettings((s) => ({ ...s, ...(x.settings as DocSettings) })); };
  const switchMode = (m: typeof mode) => { setMode(m); setTpl(null); };

  const create = async () => {
    setCreating(true); setError(null);
    try {
      const doc = unwrap(await (await api()).POST("/api/v1/documents", {
        body: { kind: tpl?.kind ?? (slides ? "slides" : "report"), template_id: tpl?.id ?? null, title: null, language: null, theme_id: null, settings: settings as never, project_id: null },
      }));
      const q = new URLSearchParams();
      if (prompt.trim()) q.set("request", prompt.trim());
      if (sources.length) q.set("src", sources.join(","));
      void qc.invalidateQueries({ queryKey: ["documents"] });
      navigate(`/create/${doc.id}${q.size ? `?${q}` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setCreating(false);
    }
  };
  const remove = async (id: string, title: string) => {
    if (!window.confirm(t("gallery.confirmDelete", { title }))) return;
    await (await api()).DELETE("/api/v1/documents/{doc_id}", { params: { path: { doc_id: id } } });
    void qc.invalidateQueries({ queryKey: ["documents"] });
  };
  const label = (x: TemplateInfo) => t(`templates.${x.id}.label`, { defaultValue: x.label });
  const desc = (x: TemplateInfo) => t(`templates.${x.id}.description`, { defaultValue: x.description });

  return (
    <div className="mx-auto max-w-[1120px] px-10 pb-20 pt-9">
      <PageHeader title={t("title")} description={t("subtitle")} />

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-raised focus-within:border-brass focus-within:shadow-[0_0_0_4px_var(--brass-wash)]">
          <label className="block">
            <span className="sr-only">{t("gallery.describe")}</span>
            <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={t("gallery.promptPlaceholder")} dir="auto"
              className="read block min-h-[116px] w-full resize-none border-0 bg-transparent px-6 pb-4 pt-5 text-[1.2rem] leading-[1.5] shadow-none outline-none focus:shadow-none" />
          </label>

          <div className="space-y-5 border-t border-border px-6 py-5">
            <div role="radiogroup" aria-label={t("title")} className="inline-flex gap-1 rounded-lg border border-border bg-surface-2 p-[3px]">
              <Button role="radio" aria-checked={!slides} size="sm" variant="ghost" className={cn("h-7 rounded-md", !slides && "bg-surface text-text shadow-raised")} onClick={() => switchMode("document")}><FileText aria-hidden />{t("kinds.document")}</Button>
              <Button role="radio" aria-checked={slides} size="sm" variant="ghost" className={cn("h-7 rounded-md", slides && "bg-surface text-text shadow-raised")} onClick={() => switchMode("presentation")}><Presentation aria-hidden />{t("kinds.presentation")}</Button>
            </div>

            <fieldset>
              <legend className="mb-0.5 text-sm font-medium">{t("gallery.sources")}</legend>
              {ready.length === 0 ? <p className="text-sm text-muted">{t("gallery.noSources")}</p> : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {ready.map((d) => {
                    const on = sources.includes(d.id);
                    return (
                      <label key={d.id} className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors", on ? "border-brass bg-brass-wash text-brass-ink" : "border-border-strong hover:bg-surface-2")}>
                        <input type="checkbox" className="accent-accent" checked={on} onChange={() => setSources((x) => (x.includes(d.id) ? x.filter((y) => y !== d.id) : [...x, d.id]))} />{d.title}
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("gallery.tone")}</span>
                <select value={settings.tone ?? "neutral"} onChange={(e) => setSettings({ ...settings, tone: e.target.value as DocSettings["tone"] })} className={sel}>{TONES.map((x) => <option key={x} value={x}>{t(`tones.${x}`)}</option>)}</select></label>
              <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("gallery.level")}</span>
                <select value={settings.readingLevel ?? "undergrad"} onChange={(e) => setSettings({ ...settings, readingLevel: e.target.value as DocSettings["readingLevel"] })} className={sel}>{LEVELS.map((x) => <option key={x} value={x}>{t(`levels.${x}`)}</option>)}</select></label>
              {slides ? (
                <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("gallery.slideCount")}</span><NumberField label={t("gallery.slideCount")} value={settings.slideCount ?? 10} min={1} max={100} className={field} onChange={(n) => setSettings({ ...settings, slideCount: n })} /></label>
              ) : (
                <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("gallery.targetWords")}</span><NumberField label={t("gallery.targetWords")} value={settings.targetWords ?? 1200} min={50} max={100000} className={field} onChange={(n) => setSettings({ ...settings, targetWords: n })} /></label>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4 border-t border-border bg-bg/60 px-6 py-4">
            {error ? <p role="alert" className="min-w-0 flex-1 text-sm text-danger">{error}</p> : <span className="flex-1" />}
            <Button size="lg" onClick={() => void create()} disabled={creating}>{creating ? t("gallery.creating") : t("gallery.create")}</Button>
          </div>
        </div>

        <section aria-label={t("gallery.templates")}>
          <SectionHead title={t("gallery.templates")} />
          <ul className="overflow-hidden rounded-xl border border-border bg-surface">
            <li className="border-t border-border first:border-t-0"><TemplateCard selected={tpl === null} title={t("gallery.blank")} body={t("gallery.blankDesc")} onClick={() => pick(null)} /></li>
            {visible.map((x) => <li key={x.id} className="border-t border-border first:border-t-0"><TemplateCard selected={tpl?.id === x.id} title={label(x)} body={desc(x)} onClick={() => pick(x)} /></li>)}
          </ul>
        </section>
      </div>

      <section aria-label={t("gallery.yourDocs")} className="mt-12">
        <SectionHead title={t("gallery.yourDocs")} />
        {documents.data?.length === 0 && <p className="text-sm text-muted">{t("gallery.noDocs")}</p>}
        {(documents.data?.length ?? 0) > 0 && (
          <ul className="overflow-hidden rounded-xl border border-border bg-surface">
            {documents.data?.map((d) => (
              <li key={d.id} className="flex items-center gap-3.5 border-t border-border px-[18px] py-3 first:border-t-0 hover:bg-surface-2">
                <span className="grid size-[34px] shrink-0 place-items-center rounded-lg bg-surface-2 text-text-2">
                  {d.kind === "slides" ? <Presentation className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <Link to={`/create/${d.id}`} className="block truncate font-medium hover:underline">{d.title}</Link>
                  <div className="text-[13px] text-muted">{t(`docKind.${d.kind}`)}</div>
                </div>
                <span className="text-[13px] text-muted">{d.updated_at.slice(0, 10)}</span>
                <Button size="icon" variant="ghost" aria-label={`${t("gallery.delete")}: ${d.title}`} onClick={() => void remove(d.id, d.title)}><Trash2 className="size-4" /></Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function TemplateCard({ selected, title, body, onClick }: { selected: boolean; title: string; body: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={cn("block w-full px-4 py-3 text-start transition-colors", selected ? "bg-brass-wash" : "hover:bg-surface-2")}>
      <span className={cn("block font-medium", selected && "text-brass-ink")}>{title}</span>
      <span className="mt-0.5 block text-[13px] text-muted">{body}</span>
    </button>
  );
}
