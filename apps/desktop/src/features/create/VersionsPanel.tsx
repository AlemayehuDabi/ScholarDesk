import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Badge, Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import type { VersionInfo } from "./hooks";

/** Every change is a version. Restoring one creates a new version, so nothing is ever lost. */
export function VersionsPanel({ docId, current, onRestore, onCompare, onCompareBranch, onMerged, disabled }: { docId: string; current: number; onRestore: (v: number) => void; onCompare?: (v: number) => void; onCompareBranch?: (name: string) => void; onMerged?: () => void; disabled: boolean }) {
  const { t, i18n } = useTranslation("create");
  const versions = useQuery({
    queryKey: ["versions", docId, current],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/versions", { params: { path: { doc_id: docId } } })) as unknown as VersionInfo[],
  });
  const qc = useQueryClient();
  const branches = useQuery({ queryKey: ["branches", docId, current], queryFn: async () => unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/branches", { params: { path: { doc_id: docId } } })) as unknown as { name: string; version: number }[] });
  const merge = async (name: string) => { await (await api()).POST("/api/v1/documents/{doc_id}/branches/{name}/merge", { params: { path: { doc_id: docId, name } } }); void qc.invalidateQueries({ queryKey: ["branches", docId] }); onMerged?.(); };
  const drop = async (name: string) => { await (await api()).DELETE("/api/v1/documents/{doc_id}/branches/{name}", { params: { path: { doc_id: docId, name } } }); void qc.invalidateQueries({ queryKey: ["branches", docId] }); };
  const when = (iso: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  if (!versions.data?.length) return <p className="p-[18px] text-sm text-muted">{t("history.empty")}</p>;
  const bl = (branches.data ?? []).filter((b) => b.name !== "main");
  return (
    <>
    {bl.length > 0 && (
      <section aria-label={t("branches.title")} className="space-y-2 border-b border-border p-[18px]">
        <h3 className="text-sm font-semibold">{t("branches.title")}</h3>
        <ul className="space-y-1">{bl.map((b) => (
          <li key={b.name} className="flex flex-wrap items-center gap-1 text-sm"><span className="me-auto truncate">{b.name}</span>
            <Button size="sm" variant="ghost" onClick={() => onCompareBranch?.(b.name)} aria-label={t("branches.compare", { name: b.name })}>{t("compare.button")}</Button>
            <Button size="sm" variant="secondary" disabled={disabled} onClick={() => void merge(b.name)} aria-label={t("branches.merge", { name: b.name })}>{t("branches.mergeShort")}</Button>
            <Button size="sm" variant="ghost" onClick={() => void drop(b.name)} aria-label={t("branches.drop", { name: b.name })}>{t("branches.dropShort")}</Button></li>))}</ul>
        <p className="text-xs text-muted">{t("branches.help")}</p>
      </section>
    )}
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
