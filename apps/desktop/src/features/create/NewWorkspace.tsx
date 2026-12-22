import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { DocSettings } from "@/lib/document";
import { useWide } from "@/stores/ui";
import { useDocs } from "../library/hooks";
import type { WorkKind } from "./CreatePage";
import { useTemplates, type DocSummary, type TemplateInfo } from "./hooks";
import { MiniPage, MiniSlide, PAGE_FOR_TEMPLATE, paletteOf } from "./minis";
import { TemplatePreview } from "./TemplatePreview";
import { Chip, Composer, Hello, MiniSelect, Privacy, TemplateGrid, StudioTabs, StudioTopBar, TemplateGallery, ThemeGallery, TitleField, type StudioTab } from "./Studio";
import { requestedSlides } from "./slideCount";
import type { ThemeInfo } from "./ThemeThumb";

const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const SLIDE_COUNTS = [6, 10, 16, 24];
const WORD_COUNTS = [500, 1200, 3000, 6000];
const withValue = (list: number[], v: number) => (list.includes(v) ? list : [...list, v].sort((a, b) => a - b));

/** A new presentation or document before it exists: describe it, pick a look, and the draft starts. Nothing is saved
 *  until you send, so leaving this page leaves nothing behind. */
export function NewWorkspace() {
  const { kind } = useParams();
  if (kind !== "presentation" && kind !== "document") return <Navigate to="/create" replace />;
  return <NewWork kind={kind} key={kind} />;
}

function NewWork({ kind }: { kind: WorkKind }) {
  const { t } = useTranslation("create");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const slides = kind === "presentation";
  useWide(slides);
  const templates = useTemplates();
  const library = useDocs(null);
  const themes = useQuery({ queryKey: ["themes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/themes")) as unknown as ThemeInfo[] });
  const [tab, setTab] = useState<StudioTab>("assistant");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [tpl, setTpl] = useState<TemplateInfo | null>(null);
  const [themeId, setThemeId] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [settings, setSettings] = useState<DocSettings>({ tone: "neutral", readingLevel: "undergrad", targetWords: 1200, slideCount: 10 });
  const [countPicked, setCountPicked] = useState(false); // chosen in the menu: wins over a number in the prompt
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mine = (templates.data ?? []).filter((x) => (x.kind === "slides") === slides);
  const themeList = themes.data ?? [];
  const activeTheme = themeId ?? tpl?.theme ?? null;
  const theme = themeList.find((x) => x.id === activeTheme);
  const ready = (library.data ?? []).filter((d) => d.status === "ready").map((d) => ({ id: d.id, title: d.title }));
  const label = (x: TemplateInfo) => t(`templates.${x.id}.label`, { defaultValue: x.label });
  // a template brings its own look: choosing one drops an earlier theme choice (the theme can still be changed after)
  const pick = (x: TemplateInfo | null) => { setTpl(x); if (x) { setThemeId(null); setSettings((s) => ({ ...s, ...(x.settings as DocSettings) })); } };

  // "6 slides" in the prompt sets the menu while typing, so what will be made is always visible. A template has its own slides.
  const slideCount = (slides && !tpl && !countPicked ? requestedSlides(prompt) : null) ?? settings.slideCount ?? 10;

  const create = async (request: string) => {
    setCreating(true); setError(null);
    try {
      const doc = unwrap(await (await api()).POST("/api/v1/documents", {
        body: { kind: tpl?.kind ?? (slides ? "slides" : "report"), template_id: tpl?.id ?? null, title: title.trim() || null, language: null, theme_id: themeId, settings: (slides ? { ...settings, slideCount } : settings) as never, project_id: null },
      }));
      const q = new URLSearchParams();
      if (request.trim()) q.set("request", request.trim());
      if (sources.length) q.set("src", sources.join(","));
      // the editor reads the kind from this list, to open in its own frame at once
      qc.setQueryData<DocSummary[]>(["documents"], (list) => list && [{ id: String(doc.id), project_id: null, kind: doc.kind as DocSummary["kind"], title: doc.title, head_version: 1, updated_at: new Date().toISOString() }, ...list]);
      void qc.invalidateQueries({ queryKey: ["documents"] });
      navigate(`/create/${doc.id}${q.size ? `?${q}` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setCreating(false);
    }
  };

  const strip = slides
    ? [...mine.filter((x) => x.collection === "core"), ...mine.filter((x) => x.collection === "studio")].slice(0, 4).map((x) => (
        <button key={x.id} type="button" aria-pressed={tpl?.id === x.id} onClick={() => pick(tpl?.id === x.id ? null : x)} className={cn("min-w-0 flex-1 rounded-[10px] border-2 p-0.5 text-center text-[11.5px] text-text-2", tpl?.id === x.id ? "border-brass" : "border-transparent")}>
          <TemplatePreview id={x.id} title={label(x)} className="mb-1" /><span className="block truncate">{label(x)}</span>
        </button>
      ))
    : mine.slice(0, 5).map((x) => (
        <button key={x.id} type="button" aria-pressed={tpl?.id === x.id} onClick={() => pick(x)} className={cn("min-w-0 flex-1 rounded-[10px] border-2 p-0.5 text-center text-[11.5px] text-text-2", tpl?.id === x.id ? "border-brass" : "border-transparent")}>
          <MiniPage v={PAGE_FOR_TEMPLATE[x.id] ?? "report"} title={label(x)} className="mb-1" /><span className="block truncate">{label(x)}</span>
        </button>
      ));

  const counts = slides ? withValue(SLIDE_COUNTS, slideCount) : withValue(WORD_COUNTS, settings.targetWords ?? 1200);
  const lengthSelect = slides
    ? <MiniSelect label={t("gallery.slideCount")} value={String(slideCount)} onChange={(v) => { setCountPicked(true); setSettings({ ...settings, slideCount: Number(v) }); }} options={counts.map((n) => ({ value: String(n), label: t("studio.slides", { count: n }) }))} />
    : <MiniSelect label={t("gallery.targetWords")} value={String(settings.targetWords ?? 1200)} onChange={(v) => setSettings({ ...settings, targetWords: Number(v) })} options={counts.map((n) => ({ value: String(n), label: t("studio.words", { count: n }) }))} />;

  const chips = (
    <>
      {tpl && <Chip removeLabel={`${t("studio.remove")}: ${label(tpl)}`} onRemove={() => setTpl(null)}>{label(tpl)}</Chip>}
      {slides && theme && <Chip removeLabel={`${t("studio.remove")}: ${t(`export.themes.${theme.id}`, { defaultValue: theme.name })}`} onRemove={() => { setThemeId(null); }}>
        <MiniSlide p={paletteOf(theme)} s={{ t: "title", title: "Aa" }} className="w-[46px] rounded" />{t(`export.themes.${theme.id}`, { defaultValue: theme.name })}</Chip>}
      {sources.map((id) => { const s = ready.find((x) => x.id === id); return s ? <Chip key={id} removeLabel={`${t("studio.remove")}: ${s.title}`} onRemove={() => setSources(sources.filter((x) => x !== id))}><span className="truncate" dir="auto">{s.title}</span></Chip> : null; })}
    </>
  );
  const hasChips = !!tpl || (slides && !!theme) || sources.length > 0;

  return (
    <div className="flex h-full flex-col">
      <StudioTopBar kind={kind}>
        <TitleField fit={slides} value={title} onChange={setTitle} placeholder={t(slides ? "studio.untitledDeck" : "studio.untitledDoc")} />
        <span className="ms-auto text-[12.5px] text-muted">{t("studio.notSaved")}</span>
      </StudioTopBar>
      <div className="grid min-h-0 flex-1 grid-cols-[420px_minmax(0,1fr)]">
        <section aria-label={t("studio.panel")} className="flex min-h-0 flex-col border-e border-border bg-surface">
          <StudioTabs tab={tab} onTab={setTab} kind={kind} />
          {tab === "assistant" && (
            <>
              <div className="flex min-h-0 flex-1 flex-col overflow-auto px-4 pb-2 pt-4">
                <Hello title={t(slides ? "studio.helloDeck" : "studio.helloDoc")} body={t("studio.helloBody")}>
                  <div className="mt-[18px] flex flex-col items-center gap-2">
                    {[1, 2, 3].map((n) => {
                      const s = t(`studio.suggest.${kind}${n}`);
                      return <button key={n} type="button" onClick={() => setPrompt(s)} className="rounded-full border border-border bg-bg px-3 py-1.5 text-[13px] text-text-2 hover:border-brass hover:bg-brass-wash">{s}</button>;
                    })}
                    <button type="button" disabled={creating} onClick={() => void create("")} className="mt-1 text-[13px] text-muted underline underline-offset-2 hover:text-text">{t("studio.startBlank")}</button>
                  </div>
                </Hello>
              </div>
              {strip.length > 0 && (
                <div className="px-4 pb-2.5">
                  <div className="mb-2 flex items-center justify-between text-[12.5px] text-muted">
                    <span>{t("studio.startWith")}</span>
                    <button type="button" onClick={() => setTab("design")} className="font-semibold text-accent underline">{t("studio.seeAll")}</button>
                  </div>
                  <div className="flex gap-2 overflow-hidden">{strip}</div>
                </div>
              )}
              {error && <p role="alert" className="mx-4 mb-2 text-sm text-danger">{error}</p>}
              <Composer
                value={prompt} onChange={setPrompt} busy={creating} onSend={() => void create(prompt)} sendLabel={t("gallery.create")}
                placeholder={t(slides ? "studio.describeDeck" : "studio.describeDoc")}
                attached={hasChips ? chips : undefined}
                sources={ready} chosen={sources} onToggleSource={(id) => setSources((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))}
                settings={<>
                  {lengthSelect}
                  <MiniSelect label={t("gallery.tone")} value={settings.tone ?? "neutral"} onChange={(v) => setSettings({ ...settings, tone: v as DocSettings["tone"] })} options={TONES.map((x) => ({ value: x as string, label: t(`tones.${x}`) }))} />
                  <MiniSelect label={t("gallery.level")} value={settings.readingLevel ?? "undergrad"} onChange={(v) => setSettings({ ...settings, readingLevel: v as DocSettings["readingLevel"] })} options={LEVELS.map((x) => ({ value: x as string, label: t(`levels.${x}`) }))} />
                </>}
              />
              <Privacy />
            </>
          )}
          {tab === "outline" && <div className="flex min-h-0 flex-1 flex-col overflow-auto p-4"><Hello title={t("studio.noOutline")} body={t(slides ? "studio.noOutlineDeck" : "studio.noOutlineDoc")} /></div>}
          {tab === "design" && (
            <div className="min-h-0 flex-1 space-y-6 overflow-auto p-4">
              {(slides ? mine.length > 0 : true) && (
                <section>
                  <h3 className="mb-3 text-[15px] font-semibold">{t("studio.template")}</h3>
                  {slides ? <TemplateGrid templates={mine} value={tpl?.id ?? null} onPick={pick} /> : <TemplateGallery templates={mine} value={tpl?.id ?? null} onPick={pick} />}
                </section>
              )}
              {themeList.length > 0 && (
                <section>
                  <h3 className="mb-3 text-[15px] font-semibold">{t("export.theme")}</h3>
                  <ThemeGallery themes={themeList} value={activeTheme} onPick={setThemeId} slides={slides} />
                  <p className="mt-3 text-[12.5px] text-muted">{t("export.themeNote")}</p>
                </section>
              )}
            </div>
          )}
        </section>
        <section aria-label={t("studio.canvas")} className="flex min-h-0 min-w-0 flex-col bg-surface-2">
          <div className="grid min-h-0 flex-1 place-items-center overflow-auto px-7 py-6">
            {slides ? (
              tpl && !themeId ? (
                <figure className="m-0 w-full max-w-[min(1100px,calc((100vh-260px)*16/9))]">
                  <TemplatePreview id={tpl.id} title={label(tpl)} className="rounded shadow-float" />
                  <figcaption className="mt-3 text-center text-[13.5px] text-muted">{t("studio.templatePreviewNote", { name: label(tpl), count: tpl.sections.length })}</figcaption>
                </figure>
              ) : <div className="relative aspect-video w-full max-w-[min(1100px,calc((100vh-260px)*16/9))] overflow-hidden rounded shadow-float" style={{ background: theme?.slides.bg ?? "#fff" }}>
                <div className="absolute inset-0 grid place-items-center p-8 text-center" style={{ color: theme?.slides.text ?? "#5d6863" }}>
                  <div><b className="title-serif mb-1.5 block text-[22px] font-medium">{t("studio.emptyDeck")}</b><span className="text-[14px] opacity-75">{t("studio.emptyDeckBody")}</span></div>
                </div>
              </div>
            ) : (
              <div className="relative w-full max-w-[min(620px,calc((100vh-200px)/1.22))]">
                {tpl ? <MiniPage v={PAGE_FOR_TEMPLATE[tpl.id] ?? "report"} title={title.trim() || label(tpl)} className="opacity-60 shadow-float" /> : <span className="sd-paper shadow-float" aria-hidden />}
                <div className="absolute inset-x-0 bottom-[9%] text-center text-[14px] text-muted">
                  <b className="title-serif mb-1 block text-[22px] font-medium text-text-2">{tpl ? label(tpl) : t("studio.emptyDoc")}</b>
                  {tpl ? t("studio.describeOnLeft") : t("studio.emptyDocBody")}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
