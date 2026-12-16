import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PageHeader } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { LANGUAGES, setLanguage, type Language } from "@/lib/i18n";
import { useUi, type ThemeMode } from "@/stores/ui";
import { ClassroomSection } from "@/features/classroom/ClassroomSection";
import { useVaultStatus } from "@/features/vault/hooks";
import { VaultSection } from "@/features/vault/VaultSection";
import { UpdatesSection } from "./UpdatesSection";
import { BackupsSection } from "./BackupsSection";
import { Panel, SettingRow, Toggle, fieldClass } from "./parts";

const LANGUAGE_NAMES: Record<Language, string> = { en: "English", fr: "Français", ar: "العربية" };
const THEMES: { mode: ThemeMode; icon: LucideIcon; key: string }[] = [
  { mode: "light", icon: Sun, key: "settings.themeLight" },
  { mode: "dark", icon: Moon, key: "settings.themeDark" },
  { mode: "system", icon: Monitor, key: "settings.themeSystem" },
];

export function SettingsPage() {
  const { t } = useTranslation(["common", "settings", "classroom", "vault", "backups"]);
  const ui = useUi();
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/settings")),
  });
  const vault = useVaultStatus();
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
  const classroomOn = settings.data?.feature_flags?.classroom !== false;
  const index = [
    { id: "appearance", label: t("settings:appearance") },
    { id: "language", label: t("settings.language") },
    { id: "online", label: t("settings.online") },
    ...(classroomOn ? [{ id: "classroom", label: t("classroom:title") }] : []),
    ...(vault.data ? [{ id: "vault", label: t("vault:title") }] : []),
    { id: "backups", label: t("backups:title") },
    { id: "updates", label: t("vault:updatesTitle") },
  ];
  const jump = (id: string) => document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <div className="mx-auto max-w-[1120px] px-10 pb-20 pt-9">
      <PageHeader title={t("settings.title")} description={t("settings:subtitle")} />
      <div className="grid gap-10 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label={t("settings:sections")} className="hidden lg:block">
          <ul className="sticky top-6 space-y-0.5">
            {index.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => jump(i.id)} className="w-full rounded-md px-2.5 py-1.5 text-start text-sm text-muted hover:bg-surface-2 hover:text-text">
                  {i.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 max-w-[760px] space-y-7">
          <div id="settings-appearance" className="scroll-mt-6">
            <Panel title={t("settings:appearance")}>
              <SettingRow label={t("settings.theme")}>
                <div role="group" aria-label={t("settings.theme")} className="inline-flex gap-0.5 rounded-lg border border-border bg-surface-2 p-[3px]">
                  {THEMES.map(({ mode, icon: Icon, key }) => (
                    <button
                      key={mode} type="button" aria-pressed={ui.theme === mode}
                      onClick={() => { ui.setTheme(mode); save.mutate({ theme: mode }); }}
                      className={cn("inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[13px] text-muted", ui.theme === mode && "bg-surface font-medium text-text shadow-raised")}
                    >
                      <Icon className="size-3.5" aria-hidden />{t(key)}
                    </button>
                  ))}
                </div>
              </SettingRow>
              <SettingRow label={`${t("settings.textSize")}: ${Math.round(ui.textScale * 100)}%`} controlId="text-size">
                <input
                  id="text-size" type="range" min={0.9} max={1.5} step={0.05} value={ui.textScale} className="w-48"
                  onChange={(e) => ui.setTextScale(Number(e.target.value))}
                  onPointerUp={() => save.mutate({ text_scale: ui.textScale })}
                  onKeyUp={() => save.mutate({ text_scale: ui.textScale })}
                />
              </SettingRow>
              <SettingRow label={t("settings.dyslexiaFont")} controlId="dyslexia">
                <Toggle id="dyslexia" checked={ui.dyslexiaFont} onChange={(v) => { ui.setDyslexiaFont(v); save.mutate({ dyslexia_font: v }); }} />
              </SettingRow>
            </Panel>
          </div>

          <div id="settings-language" className="scroll-mt-6">
            <Panel title={t("settings.language")}>
              <SettingRow label={t("settings.language")} controlId="language">
                <select id="language" className={cn(fieldClass, "w-48")} value={ui.language} onChange={(e) => changeLanguage(e.target.value as Language)}>
                  {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l]}</option>)}
                </select>
              </SettingRow>
            </Panel>
          </div>

          <div id="settings-online" className="scroll-mt-6">
            <Panel title={t("settings.online")} help={t("settings.onlineHelp")}>
              <SettingRow label={t("settings.online")} controlId="online">
                <Toggle id="online" checked={settings.data?.online_enabled ?? false} disabled={!settings.data} onChange={(v) => save.mutate({ online_enabled: v })} />
              </SettingRow>
              <SettingRow label={t("settings.contactEmail")} help={t("settings.contactEmailHelp")} controlId="contact-email">
                <input
                  id="contact-email" type="email" dir="ltr" key={settings.data?.contact_email ?? ""} defaultValue={settings.data?.contact_email ?? ""} disabled={!settings.data}
                  onBlur={(e) => { if (e.target.value !== (settings.data?.contact_email ?? "")) save.mutate({ contact_email: e.target.value }); }}
                  className={cn(fieldClass, "w-64")}
                />
              </SettingRow>
            </Panel>
          </div>

          <div id="settings-classroom" className="scroll-mt-6"><ClassroomSection /></div>
          <div id="settings-vault" className="scroll-mt-6"><VaultSection /></div>
          <div id="settings-backups" className="scroll-mt-6"><BackupsSection /></div>
          <div id="settings-updates" className="scroll-mt-6"><UpdatesSection /></div>
        </div>
      </div>
    </div>
  );
}
