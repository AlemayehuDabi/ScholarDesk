import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { HashRouter, useRoutes } from "react-router-dom";
import { Onboarding } from "@/features/onboarding";
import { loadFeatures } from "@/features/load";
import { FEATURES } from "@/features/registry";
import { LockScreen } from "@/features/vault/LockScreen";
import { useIdleLock, useVaultStatus } from "@/features/vault/hooks";
import { api } from "@/lib/api";
import { setLanguage } from "@/lib/i18n";
import { applyUiToDocument, useUi } from "@/stores/ui";
import { Layout } from "./Layout";
import { registerSystemCommands } from "./systemCommands";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false } },
});

// Features register themselves on import (registry), the app only reads the registry.
loadFeatures();
registerSystemCommands();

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
  const features = useSyncExternalStore(FEATURES.subscribe, FEATURES.all);
  return useRoutes([
    {
      element: <Layout />,
      children: [...features.flatMap((f) => f.routes), { path: "*", element: <NotFound /> }],
    },
  ]);
}

/** Shows first-launch onboarding until the user finishes it (stored in backend settings). */
export function Gate() {
  const [dismissed, setDismissed] = useState(false);
  const settings = useQuery({
    queryKey: ["settings"], retry: false,
    queryFn: async () => (await (await api()).GET("/api/v1/settings")).data,
  });
  const vault = useVaultStatus();
  const qc = useQueryClient();
  const v = vault.data;
  useIdleLock(!!v?.enabled && !v.locked, v?.idleMinutes ?? 0, () => {
    void (async () => { await (await api()).POST("/api/v1/vault/lock", { body: { force: true } }); await qc.invalidateQueries(); })();
  });
  if (v?.locked) return <LockScreen />;
  const needsOnboarding = settings.data?.onboarding_done === false && !dismissed;
  return (
    <>
      <AppRoutes />
      {needsOnboarding && <Onboarding onFinished={() => setDismissed(true)} />}
    </>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <UiEffects />
      <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Gate /></HashRouter>
    </QueryClientProvider>
  );
}
