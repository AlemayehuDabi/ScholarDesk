import { useLayoutEffect, useRef, type FocusEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SectionHead } from "@/components/ui";
import { LANGUAGES } from "@/lib/i18n";
import type { Model } from "./arrange";
import { diskSize, languageName } from "./say";

export const linkClass = "text-text-2 underline decoration-border-strong underline-offset-[3px] hover:text-text hover:decoration-current";

/** A named part of the page: rows between thin lines under a heading, with one line of advice if it needs any. */
export function Group({ title, help, action, children }: { title: string; help?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-8">
      <SectionHead title={title} action={action} />
      {help && <p className="-mt-2 mb-2.5 text-[0.8125rem] leading-[1.1875rem] text-muted">{help}</p>}
      {children}
    </section>
  );
}

/** A button that starts something often gives its place to the progress: the keyboard goes to Stop, or stays on the
 *  place itself. */
export function useHeld<T extends HTMLElement>() {
  const ref = useRef<T>(null), held = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected || document.activeElement !== document.body) return;
    held.current = null;
    (ref.current?.querySelector<HTMLElement>("button:not([disabled])") ?? ref.current)?.focus({ preventScroll: true });
  });
  return { ref, tabIndex: -1, onFocus: (e: FocusEvent) => { held.current = e.target; } };
}

/** A model or a pack in a list: its name, what it is, and what can be done with it. */
export function Item({ id, name, mark, end, actions, note, level: Heading = "h3", children }: {
  id?: string; name: string; mark?: ReactNode; end?: ReactNode; actions?: ReactNode; note?: ReactNode; level?: "h3" | "h4"; children?: ReactNode;
}) {
  const place = useHeld<HTMLLIElement>();
  return (
    <li {...place} className="px-2 py-3">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <Heading className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-sans text-[0.90625rem] font-medium leading-5">
            <span id={id} dir="auto" className="min-w-0 [overflow-wrap:anywhere]">{name}</span>{mark}
          </Heading>
          {children}
        </div>
        {end}
        {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
      {note && <div className="pt-2.5 text-[0.8125rem] leading-5">{note}</div>}
    </li>
  );
}

/** The quiet line of facts about something. */
export const Facts = ({ id, children }: { id?: string; children: ReactNode }) => (
  <p id={id} className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[0.78125rem] leading-[1.125rem] text-muted">{children}</p>
);

/** What a model is good for, and its size, tier, licence and the languages where they matter. */
export function About({ model }: { model: Model }) {
  const { t, i18n } = useTranslation("models");
  const { mine, info } = model, lang = i18n.language;
  // the catalogue writes its sentences in English; ours say the same in every language, and its own stand in for new models
  const sentence = info && t(`note.${info.id.replace(/\./g, "_")}`, { defaultValue: info.notes });
  const need = !mine && info && !info.fits ? /needs about ([\d.]+) GB/.exec(info.fit_note)?.[1] : undefined;
  const speaks = info?.languages ?? [];
  return (
    <>
      {sentence && <p className="mt-0.5 max-w-[72ch] text-[0.8125rem] leading-[1.1875rem] text-text-2"><bdi>{sentence}</bdi></p>}
      <Facts>
        {mine ? mine.size_bytes > 0 && <span className="tabular-nums">{t("onDisk", { size: diskSize(mine.size_bytes, lang) })}</span>
          : info && <span className="tabular-nums">{t("toDownload", { size: diskSize(info.size_bytes, lang) })}</span>}
        {need && <span>{t("needsAbout", { size: diskSize(Number(need) * 1024 ** 3, lang) })}</span>}
        {info && <span>{t("tierName", { tier: t(`tier.${info.tier}`) })}</span>}
        {info?.license && <span>{t("license")}: {info.license_url
          ? <a href={info.license_url} target="_blank" rel="noreferrer" dir="ltr" className={linkClass}>{info.license}</a>
          : <bdi>{info.license}</bdi>}</span>}
        {info?.verified && <span>{t("verified")}</span>}
        {speaks.length > 0 && (!speaks.includes(lang) ? <span className="text-brass-ink">{t("notFor", { language: languageName(lang, lang) })}</span>
          : speaks.length < LANGUAGES.length && <span>{t("languages", { list: speaks.map((l) => languageName(l, lang)).join(", ") })}</span>)}
        {mine && !info && <span>{t(mine.backend === "ollama" ? "fromOllama" : "fromFile")}</span>}
      </Facts>
    </>
  );
}
