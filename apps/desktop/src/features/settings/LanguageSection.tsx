import { Check } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { LANGUAGE_INFO, setLanguage } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { help, NotSaved, Section } from "./parts";
import type { Saving } from "./saving";

/** Every language by its own name first, so it can be found again after a wrong choice. Buttons, not radios: arrow keys
 *  on radios would switch the whole app to each language on the way. */
export function LanguageSection({ saving }: { saving: Saving }) {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const language = useUi((s) => s.language), title = t("common:settings.language");
  const names = useMemo(() => new Intl.DisplayNames(i18n.language, { type: "language" }), [i18n.language]);
  const show = (l: string) => { useUi.getState().setLanguage(l); void setLanguage(l); };
  const choose = (l: string) => { if (l !== language) void saving.save("language", l, language, show); };
  return (
    <Section title={title} intro={t("languageHelp")}>
      <div data-setting>
        <NotSaved of={saving.failed.language} className="mb-4 mt-0" />
        <ul aria-label={title} className="columns-2 gap-x-10 border-t border-border">
          {LANGUAGE_INFO.map((l) => (
            <li key={l.code} className="break-inside-avoid border-b border-border">
              <button type="button" aria-pressed={language === l.code} onClick={() => choose(l.code)} className="flex min-h-11 w-full items-center gap-3 px-2 py-1 text-start transition-colors hover:bg-fill">
                <Check aria-hidden className={cn("size-4 shrink-0 text-brass", language !== l.code && "invisible")} />
                <span lang={l.code} dir={l.dir} className={cn("shrink-0 text-[0.90625rem]", language === l.code && "font-medium")}>{l.name}</span>
                {language !== l.code && <span className={cn("ms-auto text-end", help, "leading-tight")}>{names.of(l.code)}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
