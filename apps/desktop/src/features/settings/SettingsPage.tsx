import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "@/lib/api";
import { LANGUAGES, setLanguage, type Language } from "@/lib/i18n";
import { useUi, type ThemeMode } from "@/stores/ui";
import { ClassroomSection } from "@/features/classroom/ClassroomSection";
import { VaultSection } from "@/features/vault/VaultSection";
import { UpdatesSection } from "./UpdatesSection";
import { BackupsSection } from "./BackupsSection";

const LANGUAGE_NAMES: Record<Language, string> = { en: "English", fr: "Français", ar: "العربية" };

export function SettingsPage() {
  const { t } = useTranslation();
  const ui = useUi();
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/settings")),
  });
  const save = useMutation({
    mutationFn: async (patch: Record<string, unknown>) =>
      unwrap(await (await api()).PUT("/api/v1/settings", { body: { ...settings.data!, ...patch } })),
    onSuccess: (data) => qc.setQueryData(["settings"], data),
  });
  const changeLanguage = (l: Language) => {
    ui.setLanguage(l);
    void setLanguage(l);
    save.mutate({ language: l });
  };
  return (
    <div className="mx-auto max-w-xl space-y-8 p-10">
      <h1 className="text-2xl font-semibold">{t("settings.title")}</h1>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{t("settings.language")}</span>
        <select
          className="w-full rounded-md border border-border bg-surface p-2" value={ui.language}
          onChange={(e) => changeLanguage(e.target.value as Language)}
        >
          {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l]}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{t("settings.theme")}</span>
        <select
          className="w-full rounded-md border border-border bg-surface p-2" value={ui.theme}
          onChange={(e) => { ui.setTheme(e.target.value as ThemeMode); save.mutate({ theme: e.target.value }); }}
        >
          <option value="system">{t("settings.themeSystem")}</option>
          <option value="light">{t("settings.themeLight")}</option>
          <option value="dark">{t("settings.themeDark")}</option>
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{t("settings.textSize")}: {Math.round(ui.textScale * 100)}%</span>
        <input
          type="range" min={0.9} max={1.5} step={0.05} value={ui.textScale} className="w-full"
          onChange={(e) => ui.setTextScale(Number(e.target.value))}
          onPointerUp={() => save.mutate({ text_scale: ui.textScale })}
          onKeyUp={() => save.mutate({ text_scale: ui.textScale })}
        />
      </label>
      <label className="flex items-center gap-3">
        <input
          type="checkbox" checked={ui.dyslexiaFont}
          onChange={(e) => { ui.setDyslexiaFont(e.target.checked); save.mutate({ dyslexia_font: e.target.checked }); }}
        />
        <span className="text-sm font-medium">{t("settings.dyslexiaFont")}</span>
      </label>
      <div className="rounded-lg border border-border bg-surface p-4">
        <label className="flex items-center gap-3">
          <input
            type="checkbox" checked={settings.data?.online_enabled ?? false} disabled={!settings.data}
            onChange={(e) => save.mutate({ online_enabled: e.target.checked })}
          />
          <span className="text-sm font-medium">{t("settings.online")}</span>
        </label>
        <p className="mt-2 text-sm text-muted">{t("settings.onlineHelp")}</p>
        <label className="mt-3 block text-sm">
          <span className="mb-1 block font-medium">{t("settings.contactEmail")}</span>
          <input
            type="email" dir="ltr" key={settings.data?.contact_email ?? ""} defaultValue={settings.data?.contact_email ?? ""} disabled={!settings.data}
            onBlur={(e) => { if (e.target.value !== (settings.data?.contact_email ?? "")) save.mutate({ contact_email: e.target.value }); }}
            className="w-full rounded-md border border-border bg-bg p-2"
          />
          <span className="mt-1 block text-xs text-muted">{t("settings.contactEmailHelp")}</span>
        </label>
      </div>
      <ClassroomSection />
      <VaultSection />
      <BackupsSection />
      <UpdatesSection />
    </div>
  );
}
