import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import { LinkProvider } from "@astryxdesign/core/Link";
import { Theme } from "@astryxdesign/core/theme";
import arSA from "@astryxdesign/core/locales/ar-SA.generated.js";
import deDE from "@astryxdesign/core/locales/de-DE.generated.js";
import esES from "@astryxdesign/core/locales/es-ES.generated.js";
import frFR from "@astryxdesign/core/locales/fr-FR.generated.js";
import jaJP from "@astryxdesign/core/locales/ja-JP.generated.js";
import koKR from "@astryxdesign/core/locales/ko-KR.generated.js";
import ptBR from "@astryxdesign/core/locales/pt-BR.generated.js";
import ruRU from "@astryxdesign/core/locales/ru-RU.generated.js";
import trTR from "@astryxdesign/core/locales/tr-TR.generated.js";
import zhCN from "@astryxdesign/core/locales/zh-CN.generated.js";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { themes, defaultThemeSlug } from "@/astryx-themes";
import { directionFor } from "@/lib/i18n";
import { resolveTheme, useUi } from "@/stores/ui";

/** The Astryx catalog for each interface language. Hindi has none yet: Astryx falls back to English there, and the
 *  strings a user actually meets are overridden from our own catalogs below. */
const ASTRYX_LOCALE: Record<string, string> = {
  en: "en", fr: "fr-FR", ar: "ar-SA", es: "es-ES", "pt-BR": "pt-BR", de: "de-DE", tr: "tr-TR", ru: "ru-RU",
  hi: "hi-IN", ko: "ko-KR", "zh-Hans": "zh-CN", ja: "ja-JP",
};
const CATALOGS = {
  "ar-SA": arSA, "de-DE": deDE, "es-ES": esES, "fr-FR": frFR, "ja-JP": jaJP, "ko-KR": koKR,
  "pt-BR": ptBR, "ru-RU": ruRU, "tr-TR": trTR, "zh-CN": zhCN,
};

/** Follows the operating system while the app's theme is "system". */
function usePrefersDark(): boolean {
  const query = typeof window !== "undefined" ? window.matchMedia?.("(prefers-color-scheme: dark)") : undefined;
  const [dark, setDark] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    query.addEventListener("change", on);
    return () => query.removeEventListener("change", on);
  }, [query]);
  return dark;
}

/** Everything Astryx components need: the ScholarDesk theme in the app's colour mode, the interface language and
 *  direction, and links that go through the app's router. Lives inside the router so `LinkProvider` can use it. */
export function AstryxProviders({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation("chat");
  const mode = resolveTheme(useUi((s) => s.theme), usePrefersDark());
  const lang = i18n.language;
  const locale = ASTRYX_LOCALE[lang] ?? "en";
  const overrides = useMemo(() => ({
    [locale]: {
      "@astryx.chatSendButton.send": t("send"),
      "@astryx.chatSendButton.stop": t("stop"),
      "@astryx.chat.composerInput.label": t("messageLabel"),
      "@astryx.chatLayoutScrollButton.scrollToBottom": t("scrollToBottom"),
    },
  }), [locale, t]);
  return (
    <InternationalizationProvider locale={locale} dir={directionFor(lang)} messages={CATALOGS} overrides={overrides}>
      <Theme theme={themes[defaultThemeSlug]} mode={mode}>
        <LinkProvider component={Link}>{children}</LinkProvider>
      </Theme>
    </InternationalizationProvider>
  );
}
