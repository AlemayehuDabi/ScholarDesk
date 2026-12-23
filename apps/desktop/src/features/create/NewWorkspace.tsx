import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { DocSettings } from "@/lib/document";
import { useDocs } from "../library/hooks";
import { useTemplates, type TemplateInfo } from "./hooks";
import { MiniPage, PAGE_FOR_TEMPLATE } from "./minis";
import { NewDeck } from "./slides/NewDeck";
import { Chip, Composer, Hello, MiniSelect, Privacy, StudioTabs, StudioTopBar, TemplateGallery, ThemeGallery, TitleField, type StudioTab } from "./Studio";
import type { ThemeInfo } from "./ThemeThumb";
import { useNewWork } from "./useNewWork";

const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const WORD_COUNTS = [500, 1200, 3000, 6000];

/** A new presentation or document before it exists. Nothing is saved until you send, so leaving this page leaves nothing
 *  behind. */
export function NewWorkspace() {
  const { kind } = useParams();
  if (kind === "presentation") return <NewDeck />;
  if (kind === "document") return <NewDocument />;
  return <Navigate to="/create" replace />;
}

/** Describe the document, pick a look, and the draft starts. */
function NewDocument() {
  const { t } = useTranslation("create");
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
  const { create, creating, error } = useNewWork();

  const mine = (templates.data ?? []).filter((x) => x.kind !== "slides");
  const themeList = themes.data ?? [];
  const label = (x: TemplateInfo) => t(`templates.${x.id}.label`, { defaultValue: x.label });
  // a template brings its own look: choosing one drops an earlier theme choice (the theme can still be changed after)
  const pick = (x: TemplateInfo | null) => { setTpl(x); if (x) { setThemeId(null); setSettings((s) => ({ ...s, ...(x.settings as DocSettings) })); } };
  const start = (request: string) => void create({ kind: tpl?.kind ?? "report", template: tpl?.id ?? null, title, theme: themeId, settings, request, sources });

  const words = settings.targetWords ?? 1200, counts = WORD_COUNTS.includes(words) ? WORD_COUNTS : [...WORD_COUNTS, words].sort((a, b) => a - b);
  const chips = [
    tpl && <Chip key="template" removeLabel={`${t("studio.remove")}: ${label(tpl)}`} onRemove={() => setTpl(null)}>{label(tpl)}</Chip>,
    ...sources.map((id) => { const s = library.data?.find((x) => x.id === id); return s && <Chip key={id} removeLabel={`${t("studio.remove")}: ${s.title}`} onRemove={() => setSources(sources.filter((x) => x !== id))}><span className="truncate" dir="auto">{s.title}</span></Chip>; }),
  ].filter(Boolean);

  return (
    <div className="flex h-full flex-col">
      <StudioTopBar>
        <TitleField value={title} onChange={setTitle} placeholder={t("studio.untitledDoc")} />
        <span className="ms-auto text-[12.5px] text-muted">{t("studio.notSaved")}</span>
      </StudioTopBar>
      <div className="grid min-h-0 flex-1 grid-cols-[420px_minmax(0,1fr)]">
        <section aria-label={t("studio.panel")} className="flex min-h-0 flex-col border-e border-border bg-surface">
          <StudioTabs tab={tab} onTab={setTab} />
          {tab === "assistant" && (
            <>
              <div className="flex min-h-0 flex-1 flex-col overflow-auto px-4 pb-2 pt-4">
                <Hello title={t("studio.helloDoc")} body={t("studio.helloBody")}>
                  <div className="mt-[18px] flex flex-col items-center gap-2">
                    {[1, 2, 3].map((n) => {
                      const s = t(`studio.suggest.document${n}`);
                      return <button key={n} type="button" onClick={() => setPrompt(s)} className="rounded-full border border-border bg-bg px-3 py-1.5 text-[13px] text-text-2 hover:border-brass hover:bg-brass-wash">{s}</button>;
                    })}
                    <button type="button" disabled={creating} onClick={() => start("")} className="mt-1 text-[13px] text-muted underline underline-offset-2 hover:text-text">{t("studio.startBlank")}</button>
                  </div>
                </Hello>
              </div>
              {mine.length > 0 && (
                <div className="px-4 pb-2.5">
                  <div className="mb-2 flex items-center justify-between text-[12.5px] text-muted">
                    <span>{t("studio.startWith")}</span>
                    <button type="button" onClick={() => setTab("design")} className="font-semibold text-accent underline">{t("studio.seeAll")}</button>
                  </div>
                  <div className="flex gap-2 overflow-hidden">{mine.slice(0, 5).map((x) => (
                    <button key={x.id} type="button" aria-pressed={tpl?.id === x.id} onClick={() => pick(x)} className={cn("min-w-0 flex-1 rounded-[10px] border-2 p-0.5 text-center text-[11.5px] text-text-2", tpl?.id === x.id ? "border-brass" : "border-transparent")}>
                      <MiniPage v={PAGE_FOR_TEMPLATE[x.id] ?? "report"} title={label(x)} className="mb-1" /><span className="block truncate">{label(x)}</span>
                    </button>
                  ))}</div>
                </div>
              )}
              {error && <p role="alert" className="mx-4 mb-2 text-sm text-danger">{error}</p>}
              <Composer
                value={prompt} onChange={setPrompt} busy={creating} onSend={() => start(prompt)} sendLabel={t("gallery.create")}
                placeholder={t("studio.describeDoc")} attached={chips.length > 0 ? chips : undefined} chosen={sources} onSources={setSources}
                settings={<>
                  <MiniSelect label={t("gallery.targetWords")} value={String(words)} onChange={(v) => setSettings({ ...settings, targetWords: Number(v) })} options={counts.map((n) => ({ value: String(n), label: t("studio.words", { count: n }) }))} />
                  <MiniSelect label={t("gallery.tone")} value={settings.tone ?? "neutral"} onChange={(v) => setSettings({ ...settings, tone: v as DocSettings["tone"] })} options={TONES.map((x) => ({ value: x as string, label: t(`tones.${x}`) }))} />
                  <MiniSelect label={t("gallery.level")} value={settings.readingLevel ?? "undergrad"} onChange={(v) => setSettings({ ...settings, readingLevel: v as DocSettings["readingLevel"] })} options={LEVELS.map((x) => ({ value: x as string, label: t(`levels.${x}`) }))} />
                </>}
              />
              <Privacy />
            </>
          )}
          {tab === "outline" && <div className="flex min-h-0 flex-1 flex-col overflow-auto p-4"><Hello title={t("studio.noOutline")} body={t("studio.noOutlineDoc")} /></div>}
          {tab === "design" && (
            <div className="min-h-0 flex-1 space-y-6 overflow-auto p-4">
              <section>
                <h3 className="mb-3 text-[15px] font-semibold">{t("studio.template")}</h3>
                <TemplateGallery templates={mine} value={tpl?.id ?? null} onPick={pick} />
              </section>
              {themeList.length > 0 && (
                <section>
                  <h3 className="mb-3 text-[15px] font-semibold">{t("export.theme")}</h3>
                  <ThemeGallery themes={themeList} value={themeId ?? tpl?.theme ?? null} onPick={setThemeId} slides={false} />
                  <p className="mt-3 text-[12.5px] text-muted">{t("export.themeNote")}</p>
                </section>
              )}
            </div>
          )}
        </section>
        <section aria-label={t("studio.canvas")} className="flex min-h-0 min-w-0 flex-col bg-surface-2">
          <div className="grid min-h-0 flex-1 place-items-center overflow-auto px-7 py-6">
            <div className="relative w-full max-w-[min(620px,calc((100vh-200px)/1.22))]">
              {tpl ? <MiniPage v={PAGE_FOR_TEMPLATE[tpl.id] ?? "report"} title={title.trim() || label(tpl)} className="opacity-60 shadow-float" /> : <span className="sd-paper shadow-float" aria-hidden />}
              <div className="absolute inset-x-0 bottom-[9%] text-center text-[14px] text-muted">
                <b className="title-serif mb-1 block text-[22px] font-medium text-text-2">{tpl ? label(tpl) : t("studio.emptyDoc")}</b>
                {tpl ? t("studio.describeOnLeft") : t("studio.emptyDocBody")}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
