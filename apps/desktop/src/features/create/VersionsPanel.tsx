import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Badge, Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import type { VersionInfo } from "./hooks";

/** Every change is a version. Restoring one creates a new version, so nothing is ever lost. */
export function VersionsPanel({ docId, current, onRestore, onCompare, disabled }: { docId: string; current: number; onRestore: (v: number) => void; onCompare?: (v: number) => void; disabled: boolean }) {
  const { t, i18n } = useTranslation("create");
  const versions = useQuery({
    queryKey: ["versions", docId, current],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/versions", { params: { path: { doc_id: docId } } })) as unknown as VersionInfo[],
  });
  const when = (iso: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  if (!versions.data?.length) return <p className="p-3 text-sm text-muted">{t("history.empty")}</p>;
  return (
    <ol aria-label={t("history.title")} className="divide-y divide-border">
      {versions.data.map((v) => (
        <li key={v.version} className="flex items-center gap-2 p-3 text-sm">
          <div className="min-w-0 flex-1">
            <div className="font-medium">{t("history.versionLabel", { n: v.version })}{v.version === current && <Badge className="ms-2 border-accent text-accent">{t("history.current")}</Badge>}</div>
            <div className="truncate text-xs text-muted">{t(`history.author.${v.author.replace(":", "_")}`, { defaultValue: v.author })} · {t(`history.kind.${v.kind}`, { defaultValue: v.kind })} · {when(v.created_at)}</div>
          </div>
          {v.version !== current && onCompare && <Button size="sm" variant="ghost" aria-label={t("compare.withCurrent", { n: v.version })} onClick={() => onCompare(v.version)}>{t("compare.button")}</Button>}
          {v.version !== current && <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onRestore(v.version)}>{t("history.restore")}</Button>}
        </li>
      ))}
    </ol>
  );
}
