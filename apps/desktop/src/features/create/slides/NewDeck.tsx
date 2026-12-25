import { useQuery } from "@tanstack/react-query";
import { Lightbulb, Plus, ShieldCheck } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ToolMenu } from "@/components/Menu";
import { NumberField } from "@/components/NumberField";
import { Select } from "@/components/Select";
import { Button } from "@/components/ui";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import type { DocSettings } from "@/lib/document";
import { useWidth } from "@/lib/width";
import { useWide } from "@/stores/ui";
import { useDocs } from "../../library/hooks";
import { useTemplates, type TemplateInfo } from "../hooks";
import { requestedSlides } from "../slideCount";
import { SourcePicker } from "../SourcePicker";
import { Chip, TitleField } from "../Studio";
import type { ThemeInfo } from "../ThemeThumb";
import { useNewWork } from "../useNewWork";
import { LookPicker } from "./LookPicker";
import { TopBar } from "./TopBar";

const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const NO_THEMES: ThemeInfo[] = [];

const Field = ({ name, children }: { name: string; children: ReactNode }) => <div className="grid gap-1"><span aria-hidden className="text-[0.78125rem] leading-[1.0625rem] text-muted">{name}</span>{children}</div>;

/** A presentation before it exists (D-030): what it is about on one side, how it will look on the other. Nothing is
 *  stored until the outline is planned or a blank deck is started. */
export function NewDeck() {
  const { t } = useTranslation("create");
  useWide(true);
  const roomy = useWidth() >= 1100;
  const templates = useTemplates(), library = useDocs(null), model = useModel(), { create, creating, error } = useNewWork();
  const themes = useQuery({ queryKey: ["themes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/themes")) as unknown as ThemeInfo[] });
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [tpl, setTpl] = useState<TemplateInfo | null>(null);
  const [theme, setTheme] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [settings, setSettings] = useState<DocSettings>({ tone: "neutral", readingLevel: "undergrad", targetWords: 1200, slideCount: 10 });
  const [counted, setCounted] = useState(false); // the number was set by hand: it wins over one in the text

  // A template brings its own slides, look, tone and level. Its slides are what will be made, so their number is fixed.
  const pick = useCallback((x: TemplateInfo | null) => { setTpl(x); setTheme(null); if (x) setSettings((s) => ({ ...s, ...(x.settings as DocSettings) })); }, []);
  const decks = useMemo(() => (templates.data ?? []).filter((x) => x.kind === "slides"), [templates.data]);
  const { refetch: again } = templates, { refetch: themesAgain } = themes;
  const retry = useCallback(() => { void again(); void themesAgain(); }, [again, themesAgain]);
  const fixed = tpl && tpl.sections.length > 1 ? tpl.sections.length : null;
  const slides = fixed ?? (counted || tpl ? null : requestedSlides(prompt)) ?? settings.slideCount ?? 10; // "6 slides" in the text counts while typing
  const start = (request: string) => void create({ kind: tpl?.kind ?? "slides", template: tpl?.id ?? null, title, theme, settings: { ...settings, slideCount: slides }, request, sources });
  const ready = prompt.trim().length > 0 && !creating && !model.none;

  const box = useRef<HTMLTextAreaElement>(null), low = roomy ? 104 : 52;
  useLayoutEffect(() => { // as tall as the text
    const el = box.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(roomy ? 260 : 120, Math.max(low, el.scrollHeight))}px`;
  }, [prompt, low, roomy]);
  const suggest = (s: string) => { setPrompt(s); requestAnimationFrame(() => { const el = box.current; el?.focus(); el?.setSelectionRange(s.length, s.length); }); };
  const ideas = [1, 2, 3].map((n) => t(`studio.suggest.presentation${n}`));

  const nameOf = (id: string) => { const d = library.data?.find((x) => x.id === id); return d ? d.title || d.original_name || "" : null; };
  const chips = sources.flatMap((id) => { const name = nameOf(id); return name === null ? [] : [<Chip key={id} removeLabel={`${t("studio.remove")}: ${name}`} onRemove={() => setSources(sources.filter((x) => x !== id))}><span className="max-w-[220px] truncate ps-1.5" dir="auto">{name}</span></Chip>]; });
  const what = (
    <div className="rounded-[12px] bg-surface p-3 shadow-[0_0_0_1px_var(--border-strong)] transition-shadow focus-within:shadow-[0_0_0_2px_var(--brass),0_0_0_5px_var(--brass-wash)]" onClick={(e) => { if (e.target === e.currentTarget) box.current?.focus(); }}>
      <textarea ref={box} autoFocus dir="auto" value={prompt} disabled={creating} aria-label={t("gallery.describe")} placeholder={t("setup.placeholder")} onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (ready) start(prompt); } }}
        className="sd-bare block w-full resize-none border-0 bg-transparent px-1 py-0 text-[1rem] leading-[1.5625rem] shadow-none outline-none focus:shadow-none" />
      {chips.length > 0 && <div className="mt-2 flex max-h-[68px] flex-wrap gap-1.5 overflow-y-auto">{chips}</div>}
      <div className="mt-1.5 flex items-center gap-1">
        <SourcePicker chosen={sources} onChange={setSources} disabled={creating} />
        {!roomy && <ToolMenu icon={Lightbulb} label={t("setup.ideas")} value={t("setup.examples")} className="px-2" items={ideas.map((s) => ({ key: s, label: s, onSelect: () => suggest(s) }))} />}
      </div>
    </div>
  );
  const options = (
    <div className="flex min-w-0 flex-wrap gap-3">
      <Field name={t("studio.slideStrip")}>
        {fixed ? <output aria-label={t("gallery.slideCount")} className="inline-flex h-9 items-center whitespace-nowrap rounded-control bg-fill px-3 text-sm">{t("setup.fromTemplate", { count: fixed })}</output>
          : <NumberField label={t("gallery.slideCount")} value={slides} min={1} max={100} onChange={(n) => { if (n !== slides) { setCounted(true); setSettings({ ...settings, slideCount: n }); } }} className="h-9 w-[76px] rounded-control border-border-strong px-3 py-0 text-sm" />}
      </Field>
      <Field name={t("gallery.tone")}><Select aria-label={t("gallery.tone")} value={settings.tone ?? "neutral"} onChange={(v) => setSettings({ ...settings, tone: v as DocSettings["tone"] })} options={TONES.map((x) => ({ value: x as string, label: t(`tones.${x}`) }))} /></Field>
      <Field name={t("gallery.level")}><Select aria-label={t("gallery.level")} value={settings.readingLevel ?? "undergrad"} onChange={(v) => setSettings({ ...settings, readingLevel: v as DocSettings["readingLevel"] })} options={LEVELS.map((x) => ({ value: x as string, label: t(`levels.${x}`) }))} /></Field>
    </div>
  );
  const go = [
    model.none && !model.loading
      ? <ChooseModel key="go" model={model} large={roomy} />
      : <Button key="go" size={roomy ? "lg" : "md"} disabled={!ready} onClick={() => start(prompt)}>{t("setup.plan")}</Button>,
    <Button key="blank" size={roomy ? "lg" : "md"} variant="secondary" disabled={creating} onClick={() => start("")}>{t("setup.blank")}</Button>,
  ];
  const notice = <ModelNotice model={model} text={t("setup.noModel")} />;
  const trouble = error && <p role="alert" className="text-[0.84375rem] leading-5 text-danger [overflow-wrap:anywhere]">{t("setup.failed")} {error}</p>;
  const heading = <h1 id="about" className="title-serif text-[1.8125rem] leading-[2.125rem] max-[1099px]:text-[1.625rem] max-[1099px]:leading-[1.9375rem]">{t("studio.helloDeck")}</h1>;
  const look = (
    <LookPicker
      templates={decks} themes={themes.data ?? NO_THEMES} loading={templates.isLoading || themes.isLoading}
      failed={templates.isError || themes.isError} onRetry={retry}
      template={tpl} theme={theme} onTemplate={pick} onTheme={setTheme} preview={roomy}
    />
  );

  return (
    <div className="flex h-full flex-col bg-surface">
      <TopBar>
        <TitleField fit value={title} onChange={setTitle} placeholder={t("studio.untitledDeck")} />
        <span className="ms-auto pe-1 text-[0.78125rem] text-muted">{t("studio.notSaved")}</span>
      </TopBar>
      {roomy ? (
        <div className="flex min-h-0 flex-1">
          <section aria-labelledby="about" className="flex w-[clamp(440px,40vw,600px)] shrink-0 flex-col overflow-y-auto border-e border-border px-9 pb-5 pt-9">
            {heading}
            <div className="mt-5 space-y-5">{what}{options}{notice}{trouble}<div className="flex flex-wrap gap-2.5">{go}</div></div>
            <h2 className="mb-1.5 mt-9 font-sans text-[0.8125rem] font-semibold">{t("setup.ideas")}</h2>
            <ul className="divide-y divide-border border-y border-border">{ideas.map((s) => (
              <li key={s}><button type="button" disabled={creating} onClick={() => suggest(s)} className="flex w-full items-start gap-3 px-1 py-2.5 text-start text-[0.875rem] leading-5 text-text-2 hover:bg-fill hover:text-text"><Plus aria-hidden className="mt-0.5 size-4 shrink-0 text-brass-ink" />{s}</button></li>
            ))}</ul>
            <p className="mt-auto flex items-center gap-1.5 pt-6 text-[0.78125rem] leading-[1.125rem] text-muted"><ShieldCheck className="size-3.5 shrink-0" aria-hidden />{t("studio.privacy")}</p>
          </section>
          {look}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[860px] space-y-4 px-9 pb-8 pt-6">
            {heading}{what}
            <div className="flex flex-wrap items-end gap-3">{options}<div className="ms-auto flex flex-row-reverse gap-2">{go}</div></div>
            {notice}{trouble}
            <div className="pt-2">{look}</div>
          </div>
        </div>
      )}
    </div>
  );
}
