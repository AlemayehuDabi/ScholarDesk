import { useQueryClient } from "@tanstack/react-query";
import { FileText, Presentation, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { NumberField } from "@/components/NumberField";
import { Button, Card } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { DocSettings } from "@/lib/document";
import { useDocs } from "../library/hooks";
import { useDocuments, useTemplates, type TemplateInfo } from "./hooks";

const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const sel = "w-full rounded-md border border-border bg-surface px-2 py-2 text-sm";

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
    <div className="mx-auto max-w-4xl space-y-8 p-8">
      <header><h1 className="text-2xl font-semibold">{t("title")}</h1><p className="text-muted">{t("subtitle")}</p></header>

      <section className="space-y-4" aria-label={t("gallery.templates")}>
        <div role="radiogroup" aria-label={t("title")} className="flex gap-2">
          <Button role="radio" aria-checked={!slides} variant={!slides ? "primary" : "secondary"} onClick={() => switchMode("document")}><FileText className="size-4" aria-hidden />{t("kinds.document")}</Button>
          <Button role="radio" aria-checked={slides} variant={slides ? "primary" : "secondary"} onClick={() => switchMode("presentation")}><Presentation className="size-4" aria-hidden />{t("kinds.presentation")}</Button>
        </div>
        <h2 className="font-medium">{t("gallery.templates")}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <TemplateCard selected={tpl === null} title={t("gallery.blank")} body={t("gallery.blankDesc")} onClick={() => pick(null)} />
          {visible.map((x) => <TemplateCard key={x.id} selected={tpl?.id === x.id} title={label(x)} body={desc(x)} onClick={() => pick(x)} />)}
        </div>
      </section>

      <Card className="space-y-4">
        <label className="block text-sm"><span className="mb-1 block font-medium">{t("gallery.describe")}</span>
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={t("gallery.promptPlaceholder")} className="w-full rounded-md border border-border bg-bg p-2" />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm"><span className="mb-1 block font-medium">{t("gallery.tone")}</span>
            <select value={settings.tone ?? "neutral"} onChange={(e) => setSettings({ ...settings, tone: e.target.value as DocSettings["tone"] })} className={sel}>{TONES.map((x) => <option key={x} value={x}>{t(`tones.${x}`)}</option>)}</select></label>
          <label className="block text-sm"><span className="mb-1 block font-medium">{t("gallery.level")}</span>
            <select value={settings.readingLevel ?? "undergrad"} onChange={(e) => setSettings({ ...settings, readingLevel: e.target.value as DocSettings["readingLevel"] })} className={sel}>{LEVELS.map((x) => <option key={x} value={x}>{t(`levels.${x}`)}</option>)}</select></label>
          {slides ? (
            <label className="block text-sm"><span className="mb-1 block font-medium">{t("gallery.slideCount")}</span><NumberField label={t("gallery.slideCount")} value={settings.slideCount ?? 10} min={1} max={100} onChange={(n) => setSettings({ ...settings, slideCount: n })} /></label>
          ) : (
            <label className="block text-sm"><span className="mb-1 block font-medium">{t("gallery.targetWords")}</span><NumberField label={t("gallery.targetWords")} value={settings.targetWords ?? 1200} min={50} max={100000} onChange={(n) => setSettings({ ...settings, targetWords: n })} /></label>
          )}
        </div>
        <fieldset><legend className="mb-1 text-sm font-medium">{t("gallery.sources")}</legend>
          {ready.length === 0 ? <p className="text-sm text-muted">{t("gallery.noSources")}</p> : (
            <div className="flex flex-wrap gap-3">
              {ready.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sources.includes(d.id)} onChange={() => setSources((s) => (s.includes(d.id) ? s.filter((x) => x !== d.id) : [...s, d.id]))} />{d.title}</label>
              ))}
            </div>
          )}
        </fieldset>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button onClick={() => void create()} disabled={creating}>{creating ? t("gallery.creating") : t("gallery.create")}</Button>
      </Card>

      <section aria-label={t("gallery.yourDocs")}>
        <h2 className="mb-2 font-medium">{t("gallery.yourDocs")}</h2>
        {documents.data?.length === 0 && <p className="text-sm text-muted">{t("gallery.noDocs")}</p>}
        <ul className="space-y-2">
          {documents.data?.map((d) => (
            <li key={d.id}>
              <Card className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1"><Link to={`/create/${d.id}`} className="truncate font-medium hover:underline">{d.title}</Link><div className="text-xs text-muted">{t(`docKind.${d.kind}`)} · {d.updated_at.slice(0, 10)}</div></div>
                <Button size="icon" variant="ghost" aria-label={`${t("gallery.delete")}: ${d.title}`} onClick={() => void remove(d.id, d.title)}><Trash2 className="size-4" /></Button>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function TemplateCard({ selected, title, body, onClick }: { selected: boolean; title: string; body: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={cn("rounded-xl border p-4 text-start transition", selected ? "border-accent bg-accent/10" : "border-border bg-surface hover:border-accent/60")}>
      <div className="font-medium">{title}</div>
      <p className="mt-1 text-xs text-muted">{body}</p>
    </button>
  );
}
