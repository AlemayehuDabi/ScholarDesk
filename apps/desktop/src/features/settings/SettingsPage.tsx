import { Check } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Page, PageBar } from "@/components/page";
import { ClassroomSection } from "@/features/classroom/ClassroomSection";
import { useClassroom } from "@/features/classroom/hooks";
import { VaultSection } from "@/features/vault/VaultSection";
import { cn } from "@/lib/cn";
import { useWidth } from "@/lib/width";
import { NARROW, useUi } from "@/stores/ui";
import { AppearanceSection } from "./AppearanceSection";
import { BackupsSection } from "./BackupsSection";
import { LanguageSection } from "./LanguageSection";
import { OnlineSection } from "./OnlineSection";
import { useSaving, useSettings } from "./saving";
import { UpdatesSection } from "./UpdatesSection";

/** Whether the list of sections fits beside a column that is still wide enough to read, at this text size. */
function useRoom(): boolean {
  const { sidebarOpen, textScale } = useUi(), width = useWidth();
  return width / textScale - (sidebarOpen && width >= NARROW ? 240 : 60) >= 740;
}

/** All settings, one section at a time, each with its own address. A section that was opened stays in place while others
 *  are shown, so what was typed there and a job that runs there are still there on the way back. */
export function SettingsPage() {
  const { t } = useTranslation(["settings", "common", "classroom", "vault", "backups"]);
  const { section } = useParams(), navigate = useNavigate(), room = useRoom();
  const settings = useSettings(), classOn = settings.data?.feature_flags?.classroom !== false, { host, client } = useClassroom(classOn).data ?? {};

  // "Saved" stands in the bar for a moment after each change that was kept
  const [savedAt, setSavedAt] = useState(0), note = useCallback((saved: boolean) => setSavedAt(saved ? Date.now() : 0), []);
  useEffect(() => {
    if (!savedAt) return;
    const id = setTimeout(() => setSavedAt(0), 2500);
    return () => clearTimeout(id);
  }, [savedAt]);
  const saving = useSaving(note);

  const sections: { id: string; name: string; /** Something is running there. */ live?: string; body: ReactNode }[] = [
    { id: "appearance", name: t("appearance"), body: <AppearanceSection saving={saving} /> },
    { id: "language", name: t("common:settings.language"), body: <LanguageSection saving={saving} /> },
    { id: "online", name: t("common:settings.online"), body: <OnlineSection saving={saving} /> },
    ...(classOn ? [{ id: "classroom", name: t("classroom:title"), live: host?.running ? t("classroom:open") : client?.connected ? t("classroom:joined") : undefined, body: <ClassroomSection /> }] : []),
    { id: "vault", name: t("vault:title"), body: <VaultSection onSave={note} /> },
    { id: "backups", name: t("backups:title"), body: <BackupsSection /> },
    { id: "updates", name: t("updates.title"), body: <UpdatesSection /> },
  ];
  const here = sections.find((s) => s.id === section) ?? sections[0]!;
  const [opened, setOpened] = useState([here.id]);
  if (!opened.includes(here.id)) setOpened([...opened, here.id]);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [here.id]);

  return (
    <Page
      flush className="flex-row"
      bar={
        <PageBar title={t("common:settings.title")} tabs={!room && (
          <ToolMenu label={`${t("sections")}: ${here.name}`} value={here.name} className="ms-1 min-w-0 shrink text-[0.84375rem]"
            items={sections.map((s) => ({ key: s.id, label: s.live ? `${s.name} (${s.live})` : s.name, checked: s === here, onSelect: () => navigate(`/settings/${s.id}`) }))} />
        )}>
          <span role="status" className="flex items-center gap-1.5 pe-2 text-[0.78125rem] text-muted">
            {saving.busy ? <span className="sd-late">{t("saving")}</span> : savedAt > 0 && <><Check aria-hidden className="size-3.5 text-ok" />{t("saved")}</>}
          </span>
        </PageBar>
      }
    >
      {room && (
        <nav aria-label={t("sections")} className="flex w-list shrink-0 flex-col overflow-y-auto border-e border-border bg-surface px-2 pb-4 pt-3">
          <ul className="space-y-0.5">
            {sections.map((s) => (
              <li key={s.id}>
                <Link to={`/settings/${s.id}`} aria-current={s === here ? "page" : undefined}
                  className={cn("flex min-h-8 items-start gap-2 rounded-tool px-2.5 py-1.5 text-[0.84375rem] leading-5 transition-colors", s === here ? "bg-accent-wash font-medium text-accent-wash-ink" : "text-text-2 hover:bg-fill hover:text-text")}>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{s.name}</span>
                  {s.live && <span title={s.live} className="mt-1.5 size-2 shrink-0 rounded-full bg-ok"><span className="sr-only">{s.live}</span></span>}
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-auto px-2.5 pt-6 text-[0.78125rem] leading-normal text-muted">{t("subtitle")}</p>
        </nav>
      )}
      <div ref={body} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[45rem] px-8 pb-10 pt-7 max-[1000px]:px-5 [@media(max-height:700px)]:pt-4">
          {sections.map((s) => opened.includes(s.id) && <div key={s.id} hidden={s !== here}>{s.body}</div>)}
        </div>
      </div>
    </Page>
  );
}
