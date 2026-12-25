import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Lightbulb, Plus, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Select } from "@/components/Select";
import { Button } from "@/components/ui";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import type { DocSettings } from "@/lib/document";
import { useWidth } from "@/lib/width";
import { NARROW, useWide } from "@/stores/ui";
import { useDocs } from "../../library/hooks";
import { useTemplates, type TemplateInfo } from "../hooks";
import { TopBar } from "../slides/TopBar";
import { SourcePicker } from "../SourcePicker";
import { Chip, TitleField } from "../Studio";
import type { ThemeInfo } from "../ThemeThumb";
import { useNewWork } from "../useNewWork";
import { PagePicker } from "./PagePicker";

const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const LENGTHS = [500, 1200, 3000, 6000];
const NO_THEMES: ThemeInfo[] = [];

const Field = ({ name, children }: { name: string; children: ReactNode }) => <div className="grid gap-1"><span aria-hidden className="text-[0.78125rem] leading-[1.0625rem] text-muted">{name}</span>{children}</div>;

/** The examples where the window is too narrow to list them. Each can be read whole, and a chosen one leaves the keyboard
 *  in the box it went into (`ToolMenu` cuts long lines and takes the keyboard back to its button). */
function Examples({ ideas, onPick }: { ideas: string[]; onPick: (idea: string) => void }) {
  const { t } = useTranslation("create");
  const picked = useRef<string | null>(null);
  return (
    <Dropdown.Root modal={false} dir={document.documentElement.dir === "rtl" ? "rtl" : "ltr"}>
      <Dropdown.Trigger className="inline-flex h-tool shrink-0 items-center gap-1.5 whitespace-nowrap rounded-tool px-2 text-[0.8125rem] text-text-2 hover:bg-fill hover:text-text data-[state=open]:bg-fill">
        <Lightbulb aria-hidden className="size-4" />{t("setup.examples")}<ChevronDown aria-hidden className="size-3.5 text-muted" />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="start" sideOffset={6} collisionPadding={8} className="sd-menu z-50 w-[360px] max-w-[calc(100vw-16px)] rounded-[10px] bg-surface p-1 shadow-float"
          onCloseAutoFocus={(e) => { const idea = picked.current; picked.current = null; if (idea !== null) { e.preventDefault(); onPick(idea); } }}>
          {ideas.map((s) => <Dropdown.Item key={s} onSelect={() => { picked.current = s; }} className="cursor-default select-none rounded-tool px-2.5 py-1.5 text-[0.84375rem] leading-5 text-text-2 outline-none data-[highlighted]:bg-fill data-[highlighted]:text-text">{s}</Dropdown.Item>)}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

/** A document before it exists, the sibling of `slides/NewDeck`: what it is about on one side, how it will look on the
 *  other. Nothing is stored until the outline is planned or a blank document is started. */
export function NewDocument() {
  const { t } = useTranslation("create");
  useWide(true);
  const roomy = useWidth() >= NARROW;
  const templates = useTemplates(), library = useDocs(null), model = useModel(), { create, creating, error } = useNewWork();
  const themes = useQuery({ queryKey: ["themes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/themes")) as unknown as ThemeInfo[] });
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [tpl, setTpl] = useState<TemplateInfo | null>(null);
  const [theme, setTheme] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [settings, setSettings] = useState<DocSettings>({ tone: "neutral", readingLevel: "undergrad", targetWords: 1200, slideCount: 10 });

  // A template brings its own sections, look, length, tone and level; all but the sections can still be changed. Without
  // one, what was chosen stays.
  const pick = useCallback((x: TemplateInfo | null) => { setTpl(x); if (x) { setTheme(null); setSettings((s) => ({ ...s, ...(x.settings as DocSettings) })); } }, []);
  const mine = useMemo(() => (templates.data ?? []).filter((x) => x.kind !== "slides"), [templates.data]);
  const { refetch: again } = templates, { refetch: themesAgain } = themes;
  const retry = useCallback(() => { void again(); void themesAgain(); }, [again, themesAgain]);
  const start = (request: string) => void create({ kind: tpl?.kind ?? "report", template: tpl?.id ?? null, title, theme, settings, request, sources });
  const ready = prompt.trim().length > 0 && !creating && !model.none;

  const box = useRef<HTMLTextAreaElement>(null), low = roomy ? 104 : 52;
  useLayoutEffect(() => { // as tall as the text
    const el = box.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(roomy ? 260 : 120, Math.max(low, el.scrollHeight))}px`;
  }, [prompt, low, roomy]);
  useEffect(() => { if (error) box.current?.focus(); }, [error]); // it was switched off meanwhile and lost the keyboard
  const suggest = (s: string) => { setPrompt(s); requestAnimationFrame(() => { const el = box.current; el?.focus(); el?.setSelectionRange(s.length, s.length); }); };
  const ideas = [1, 2, 3].map((n) => t(`studio.suggest.document${n}`));

  const chips = sources.flatMap((id) => {
    const d = library.data?.find((x) => x.id === id), name = d && (d.title || d.original_name || "");
    return name === undefined ? [] : [<Chip key={id} removeLabel={`${t("studio.remove")}: ${name}`} onRemove={() => { setSources(sources.filter((x) => x !== id)); box.current?.focus(); }}><span className="max-w-[220px] truncate ps-1.5" dir="auto">{name}</span></Chip>];
  });
  const what = (
    <div className="rounded-[12px] bg-surface p-3 shadow-[0_0_0_1px_var(--border-strong)] transition-shadow focus-within:shadow-[0_0_0_2px_var(--brass),0_0_0_5px_var(--brass-wash)]" onClick={(e) => { if (e.target === e.currentTarget) box.current?.focus(); }}>
      <textarea ref={box} autoFocus dir="auto" value={prompt} disabled={creating} aria-label={t("gallery.describe")} placeholder={t("setup.placeholderDoc")} onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (ready) start(prompt); } }}
        className="sd-bare block w-full resize-none border-0 bg-transparent px-1 py-0 text-[1rem] leading-[1.5625rem] shadow-none outline-none focus:shadow-none" />
      {chips.length > 0 && <div className="mt-2 flex max-h-[68px] flex-wrap gap-1.5 overflow-y-auto">{chips}</div>}
      <div className="mt-1.5 flex items-center gap-1">
        <SourcePicker chosen={sources} onChange={setSources} disabled={creating} />
        {!roomy && <Examples ideas={ideas} onPick={suggest} />}
      </div>
    </div>
  );
  const words = settings.targetWords ?? 1200, lengths = LENGTHS.includes(words) ? LENGTHS : [...LENGTHS, words].sort((a, b) => a - b);
  const options = (
    <div className="flex min-w-0 flex-wrap gap-3">
      <Field name={t("setup.length")}><Select aria-label={t("gallery.targetWords")} value={String(words)} onChange={(v) => setSettings({ ...settings, targetWords: Number(v) })} options={lengths.map((n) => ({ value: String(n), label: t("studio.words", { count: n }) }))} /></Field>
      <Field name={t("gallery.tone")}><Select aria-label={t("gallery.tone")} value={settings.tone ?? "neutral"} onChange={(v) => setSettings({ ...settings, tone: v as DocSettings["tone"] })} options={TONES.map((x) => ({ value: x as string, label: t(`tones.${x}`) }))} /></Field>
      <Field name={t("gallery.level")}><Select aria-label={t("gallery.level")} value={settings.readingLevel ?? "undergrad"} onChange={(v) => setSettings({ ...settings, readingLevel: v as DocSettings["readingLevel"] })} options={LEVELS.map((x) => ({ value: x as string, label: t(`levels.${x}`) }))} /></Field>
    </div>
  );
  const go = [
    model.none && !model.loading
      ? <ChooseModel key="go" model={model} large />
      : <Button key="go" size="lg" disabled={!ready} onClick={() => start(prompt)}>{t("setup.plan")}</Button>,
    <Button key="blank" size="lg" variant="secondary" disabled={creating} onClick={() => start("")}>{t("setup.blank")}</Button>,
  ];
  const notice = <ModelNotice model={model} text={t("setup.noModel")} />;
  const trouble = error && <p role="alert" className="text-[0.84375rem] leading-5 text-danger [overflow-wrap:anywhere]">{t("setup.failedDoc")} {error}</p>;
  const heading = <h1 id="about" className="title-serif text-[1.8125rem] leading-[2.125rem] max-[1099px]:text-[1.625rem] max-[1099px]:leading-[1.9375rem]">{t("studio.helloDoc")}</h1>;
  const privacy = <p className="mt-auto flex items-center gap-1.5 pt-6 text-[0.78125rem] leading-[1.125rem] text-muted"><ShieldCheck className="size-3.5 shrink-0" aria-hidden />{t("studio.privacy")}</p>;
  const look = (
    <PagePicker
      templates={mine} themes={themes.data ?? NO_THEMES} loading={templates.isLoading || themes.isLoading}
      failed={templates.isError || themes.isError} onRetry={retry} title={title}
      template={tpl} theme={theme} onTemplate={pick} onTheme={setTheme} preview={roomy}
    />
  );

  return (
    <div className="flex h-full flex-col bg-surface">
      <TopBar>
        <TitleField fit value={title} onChange={setTitle} placeholder={t("studio.untitledDoc")} />
        <span role="status" className="ms-auto pe-1 text-[0.78125rem] text-muted">{creating ? t("editor.saving") : t("studio.notSaved")}</span>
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
            {privacy}
          </section>
          {look}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[860px] space-y-4 px-9 pb-8 pt-6">
            {heading}{what}
            <div className="flex flex-wrap items-end gap-3">{options}<div className="ms-auto flex gap-2 [&_button]:h-9 [&_button]:px-4 [&_button]:text-sm">{[...go].reverse()}</div></div>
            {notice}{trouble}
            <div className="pt-2">{look}</div>
            {privacy}
          </div>
        </div>
      )}
    </div>
  );
}
