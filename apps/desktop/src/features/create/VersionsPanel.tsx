import { useTranslation } from "react-i18next";
import { Badge, Button } from "@/components/ui";
import { Branches } from "./Branches";
import { useVersions } from "./hooks";

/** Every change is a version. Restoring one creates a new version, so nothing is ever lost. */
export function VersionsPanel({ docId, current, onRestore, onCompare, onCompareBranch, onMerged, disabled }: { docId: string; current: number; onRestore: (v: number) => void; onCompare?: (v: number) => void; onCompareBranch?: (name: string) => void; onMerged?: () => void; disabled: boolean }) {
  const { t, i18n } = useTranslation("create");
  const versions = useVersions(docId, current);
  const when = (iso: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  if (versions.isError && !versions.data) return <div role="alert" className="space-y-3 p-[18px] text-sm text-text-2"><p>{t("history.failed")}</p><Button size="sm" variant="secondary" onClick={() => void versions.refetch()}>{t("slide.tryAgain")}</Button></div>;
  if (!versions.data) return <p role="status" className="p-[18px] text-sm text-muted">{t("history.loading")}</p>;
  if (!versions.data.length) return <p className="p-[18px] text-sm text-muted">{t("history.empty")}</p>;
  return (
    <>
    <Branches docId={docId} current={current} disabled={disabled} onCompare={onCompareBranch} onMerged={onMerged} />
    <ol aria-label={t("history.title")} className="relative p-[18px] ps-[30px]">
      {versions.data.map((v) => (
        <li key={v.version} className="relative flex items-center gap-2 pb-4 text-sm last:pb-0 before:absolute before:-start-[18px] before:top-[7px] before:size-2 before:rounded-full before:border-2 before:border-brass-rule before:bg-surface after:absolute after:-start-[14.5px] after:top-4 after:bottom-0 after:w-px after:bg-border last:after:hidden data-[current=true]:before:border-brass data-[current=true]:before:bg-brass" data-current={v.version === current}>
          <div className="min-w-0 flex-1">
            <div className="font-medium">{t("history.versionLabel", { n: v.version })}{v.version === current && <Badge tone="brass" className="ms-2">{t("history.current")}</Badge>}</div>
            <div className="truncate text-xs text-muted">{t(`history.author.${v.author.replace(":", "_")}`, { defaultValue: v.author })} · {t(`history.kind.${v.kind}`, { defaultValue: v.kind })} · {when(v.created_at)}</div>
          </div>
          {v.version !== current && onCompare && <Button size="sm" variant="ghost" aria-label={t("compare.withCurrent", { n: v.version })} onClick={() => onCompare(v.version)}>{t("compare.button")}</Button>}
          {v.version !== current && <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onRestore(v.version)}>{t("history.restore")}</Button>}
        </li>
      ))}
    </ol>
    </>
  );
}
