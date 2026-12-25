import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Library, MessageSquare, ShieldCheck, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { BrandMark } from "@/components/BrandMark";
import { Field, inputClass } from "@/components/fields";
import { RowIcon } from "@/components/page";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { LANGUAGE_NAMES, LANGUAGES, setLanguage, type Language } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { errorText } from "../models/say";
import { ModelStep, useModelSetup } from "./ModelStep";

const STEPS = ["language", "model", "start"] as const;
const FIRST = [["add", Library], ["ask", MessageSquare], ["write", Sparkles]] as const;

/** The footer's buttons stand in the same place on every step: a double click must not answer the next one too. */
const once = (run?: () => void) => (e: MouseEvent) => { if (e.detail > 1) e.preventDefault(); else run?.(); };

/** First launch: language, a model, then what to do first and the project's name. Every step can be passed. */
export function Onboarding({ onFinished }: { onFinished: () => void }) {
  const { t } = useTranslation(["onboarding", "common", "models"]);
  const { language, setLanguage: storeLanguage } = useUi();
  const qc = useQueryClient(), setup = useModelSetup();
  const [step, setStep] = useState(0);
  const [project, setProject] = useState<string | null>(null); // untouched, it follows the language
  const picked = useRef<Language | null>(null), saving = useRef(Promise.resolve()), made = useRef(false);
  const root = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null), body = useRef<HTMLDivElement>(null);

  // the app behind is out of reach for the keyboard and screen readers until this is done
  useEffect(() => {
    const me = root.current!, behind = [...me.parentElement!.children].filter((e) => e !== me && !e.hasAttribute("inert"));
    behind.forEach((e) => e.setAttribute("inert", ""));
    // nor do the app's Ctrl shortcuts reach it (Ctrl+K opened the search over these steps); copy and paste still work
    const hold = (e: globalThis.KeyboardEvent) => { if (e.ctrlKey || e.metaKey) e.stopPropagation(); };
    window.addEventListener("keydown", hold, true);
    return () => { behind.forEach((e) => e.removeAttribute("inert")); window.removeEventListener("keydown", hold, true); };
  }, []);
  useEffect(() => {
    if (step === 0) root.current?.querySelector<HTMLElement>("[role=radio][aria-checked=true]")?.focus();
    else title.current?.focus();
    body.current?.scrollTo?.(0, 0);
  }, [step]);

  const pickLanguage = (l: Language) => {
    storeLanguage(l);
    void setLanguage(l);
    picked.current = l;
    // one after the other, so the last choice is the one that stays
    saving.current = saving.current.then(async () => {
      const c = await api();
      const current = unwrap(await c.GET("/api/v1/settings"));
      await c.PUT("/api/v1/settings", { body: { ...current, language: l, ui_language_confirmed: true } });
    }).catch(() => undefined); // finishing sends it again
  };

  const finish = useMutation({
    mutationFn: async () => {
      await saving.current;
      const c = await api(), name = (project ?? t("projectDefault")).trim();
      if (name && !made.current) { unwrap(await c.POST("/api/v1/projects", { body: { name } })); made.current = true; }
      const current = unwrap(await c.GET("/api/v1/settings"));
      const chosen = picked.current && { language: picked.current, ui_language_confirmed: true };
      unwrap(await c.PUT("/api/v1/settings", { body: { ...current, ...chosen, onboarding_done: true } }));
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["settings"] });
      onFinished();
    },
  });

  // a button that had the focus can go away with what it started: the focus goes to what took its place
  useEffect(() => {
    if (document.activeElement !== document.body) return;
    const job = `[data-job=${setup.busy?.from ?? setup.trouble?.from ?? "offer"}]`;
    root.current?.querySelector<HTMLElement>(step === 1 && !setup.ready ? `${job} input:not(:disabled), ${job} button:not(:disabled)` : "[data-next]:not(:disabled)")?.focus();
  }, [step, setup.busy, setup.job.jobId, !!setup.ready, finish.isError]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = () => setStep((s) => s + 1);
  const count = t("step", { n: step + 1, total: STEPS.length });
  // what each step that is behind came to
  const came = [step > 0 && (LANGUAGE_NAMES[language] ?? language),
    setup.ready ? setup.ready.name : setup.busy ? t("models:downloading") : step > 1 && t("later")];

  return (
    <div ref={root} className="fixed inset-0 z-50 flex bg-bg" role="dialog" aria-modal="true" aria-labelledby="onb-title">
      <div className="spine relative hidden w-[300px] shrink-0 flex-col overflow-y-auto bg-binding px-7 py-8 text-binding-text max-[1100px]:w-[248px] md:flex">
        <div className="flex items-center gap-2.5 text-[#f2f5f3]">
          <BrandMark />
          <span className="title-serif text-[1.375rem]">{t("common:app.name")}</span>
        </div>
        <ol className="mt-12 space-y-5" aria-label={count}>
          {STEPS.map((key, i) => (
            <li key={key} aria-current={i === step ? "step" : undefined} className={cn("flex gap-3", i === step ? "text-[#f2f5f3]" : "text-binding-muted")}>
              <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[0.75rem] font-medium tabular-nums", i === step ? "bg-brass text-[#17130a]" : i < step ? "bg-binding-active text-binding-text" : "border border-binding-rule")}>
                {i < step ? <Check className="size-3.5" aria-hidden /> : i + 1}
              </span>
              <span className="min-w-0 pt-0.5">
                <span className={cn("block text-[0.875rem] leading-5", i === step && "font-medium")}>{t(`steps.${key}`)}</span>
                {came[i] && i !== step && <span dir="auto" className="block truncate text-start text-[0.78125rem] leading-[1.125rem] text-binding-muted">{came[i]}</span>}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-auto flex items-start gap-2 pt-6 text-[0.8125rem] leading-5 text-binding-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />{t("private")}
        </p>
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-center">
        {/* a fixed frame, so the heading and the buttons stay where they were from one step to the next */}
        <div className="flex h-full max-h-[640px] w-full max-w-[624px] flex-col">
          <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-8 pb-5 pt-8 [@media(max-height:680px)]:pt-6">
            <p className="mb-2 text-[0.8125rem] text-muted md:hidden">{count}</p>
            <h1 id="onb-title" ref={title} tabIndex={-1} className="title-serif sd-bare text-[1.875rem] leading-[2.375rem] outline-none [overflow-wrap:anywhere]">
              {t(step === 0 ? "welcome" : step === 1 ? "modelTitle" : "startTitle")}
            </h1>

            {step === 0 && (
              <>
                <p className="mt-2 text-[0.9375rem] leading-[1.4375rem] text-text-2">{t("intro")}</p>
                <h2 id="onb-language" className="mt-8 font-sans text-[0.8125rem] font-medium text-text-2">{t("chooseLanguage")}</h2>
                <Languages labelledBy="onb-language" value={language} onPick={pickLanguage} onNext={next} />
                <p className="mt-3 text-[0.8125rem] leading-5 text-muted">{t("languageLater")}</p>
              </>
            )}

            {step === 1 && <ModelStep setup={setup} />}

            {step === 2 && (
              <>
                <ul className="mt-5 divide-y divide-border border-y border-border">
                  {FIRST.map(([key, icon]) => (
                    <li key={key} className="flex items-start gap-3 py-3">
                      <RowIcon icon={icon} />
                      <div className="min-w-0">
                        <p className="text-[0.90625rem] font-medium leading-5">{t(`first.${key}`)}</p>
                        <p className="text-[0.8125rem] leading-[1.1875rem] text-muted">{t(`first.${key}Help`)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                {!setup.ready && <p className="mt-3 text-[0.8125rem] leading-5 text-brass-ink">{t("needsModel")}</p>}
                <form id="onb-finish" className="mt-6" onSubmit={(e) => { e.preventDefault(); if (!finish.isPending) finish.mutate(); }}>
                  <Field label={t("projectName")} help={t("projectHelp")}>
                    {(ids) => <input {...ids} dir="auto" autoComplete="off" maxLength={120} value={project ?? t("projectDefault")} onChange={(e) => setProject(e.target.value)} className={inputClass} />}
                  </Field>
                </form>
              </>
            )}
          </div>

          {/* a line only where the page can run under the buttons */}
          <div className="shrink-0 border-border px-8 py-4 [@media(max-height:680px)]:border-t">
            {finish.isError && step === 2 && (
              <p role="alert" className="mb-3 text-[0.8125rem] leading-5 text-danger [overflow-wrap:anywhere]">{t("finishFailed")} <span dir="auto">{errorText(finish.error.message, t)}</span></p>
            )}
            <div className="flex items-center justify-between gap-2">
              {step > 0 ? <Button variant="ghost" size="lg" className="-ms-3 px-3" onClick={once(() => setStep(step - 1))}><ArrowLeft aria-hidden className="rtl:scale-x-[-1]" />{t("common:actions.back")}</Button> : <span />}
              {/* keys: a button that turned into the next one under the Enter key would act twice */}
              {step === 0 ? <Button key="language" size="lg" onClick={once(next)}>{t("continue")}</Button>
                : step === 1 ? (setup.ready ? <Button key="ready" data-next size="lg" onClick={once(next)}>{t("continue")}</Button>
                  : <Button key="skip" size="lg" variant="secondary" disabled={!!setup.busy} onClick={once(next)}>{t("skip")}</Button>)
                : <Button key="finish" data-next size="lg" type="submit" form="onb-finish" disabled={finish.isPending} onClick={once()}>{t(finish.isPending ? "finishing" : "finish")}</Button>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const COLUMNS = 3;

/** The shipped languages in their own scripts. One radio group: arrows move the choice, the app follows at once. */
function Languages({ labelledBy, value, onPick, onNext }: { labelledBy: string; value: Language; onPick: (l: Language) => void; onNext: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); onNext(); return; }
    const rtl = document.documentElement.dir === "rtl", n = LANGUAGES.length, i = Math.max(0, LANGUAGES.indexOf(value));
    const by = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS, Home: -i, End: n - 1 - i }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const to = (i + by + n) % n;
    onPick(LANGUAGES[to]!);
    box.current?.querySelectorAll<HTMLElement>("[role=radio]")[to]?.focus();
  };
  return (
    <div ref={box} role="radiogroup" aria-labelledby={labelledBy} onKeyDown={keys} className="mt-2 grid grid-cols-3 gap-2">
      {LANGUAGES.map((l) => (
        <button key={l} type="button" role="radio" aria-checked={l === value} tabIndex={l === value ? 0 : -1} onClick={() => onPick(l)}
          className={cn("flex min-h-11 items-center gap-2 rounded-control border px-3 py-1.5 text-start text-[0.875rem] leading-5 transition-colors", l === value ? "border-accent bg-accent-wash font-medium text-accent-wash-ink" : "border-border hover:border-border-strong hover:bg-fill")}>
          {/* its own direction, but at the start of the cell like its neighbours */}
          <bdi lang={l} className="min-w-0">{LANGUAGE_NAMES[l] ?? l}</bdi>
          {l === value && <Check aria-hidden className="ms-auto size-4 shrink-0" />}
        </button>
      ))}
    </div>
  );
}
