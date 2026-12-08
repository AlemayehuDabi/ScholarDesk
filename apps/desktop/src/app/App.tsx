import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { HashRouter, Route, Routes } from "react-router-dom";
import { Placeholder } from "@/components/Placeholder";
import { HomePage } from "@/features/HomePage";
import { SettingsPage } from "@/features/SettingsPage";
import { setLanguage } from "@/lib/i18n";
import { applyUiToDocument, useUi } from "@/stores/ui";
import { Layout } from "./Layout";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false } },
});

function UiEffects() {
  const { theme, textScale, dyslexiaFont, language } = useUi();
  useEffect(() => applyUiToDocument({ theme, textScale, dyslexiaFont }), [theme, textScale, dyslexiaFont]);
  useEffect(() => { void setLanguage(language); }, [language]);
  return null;
}

function NotFound() {
  const { t } = useTranslation();
  return <div className="p-8">{t("errors.notFound")}</div>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="chat" element={<Placeholder titleKey="nav.chat" />} />
        <Route path="create" element={<Placeholder titleKey="nav.create" />} />
        <Route path="study" element={<Placeholder titleKey="nav.study" />} />
        <Route path="library" element={<Placeholder titleKey="nav.library" />} />
        <Route path="research" element={<Placeholder titleKey="nav.research" />} />
        <Route path="models" element={<Placeholder titleKey="nav.models" />} />
        <Route path="packs" element={<Placeholder titleKey="nav.packs" />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <UiEffects />
      <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /></HashRouter>
    </QueryClientProvider>
  );
}
