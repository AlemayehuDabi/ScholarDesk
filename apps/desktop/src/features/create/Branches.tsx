import { useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ToolMenu } from "@/components/Menu";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useBranches } from "./hooks";
import { reason } from "./useDocumentSession";

/** Trial copies of a document: compare one, bring it in, or (rarely, so from a menu) delete it. */
export function Branches({ docId, current, disabled, onCompare, onMerged }: { docId: string; current: number; disabled: boolean; onCompare?: (name: string) => void; onMerged?: () => void }) {
  const { t } = useTranslation("create");
  const qc = useQueryClient();
  const branches = useBranches(docId, current);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (act: () => Promise<void>) => {
    setBusy(true); setProblem(null);
    try { await act(); } catch (e) { setProblem(`${t("trouble.branch")} ${reason(e, t)}`); }
    void qc.invalidateQueries({ queryKey: ["branches", docId] });
    setBusy(false);
  };
  const path = (name: string) => ({ params: { path: { doc_id: docId, name } } });
  const merge = (name: string) => run(async () => { unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/branches/{name}/merge", path(name))); onMerged?.(); });
  const drop = (name: string) => run(async () => { unwrap(await (await api()).DELETE("/api/v1/documents/{doc_id}/branches/{name}", path(name))); });
  if (!branches.data?.length) return null;
  return (
    <section aria-label={t("branches.title")} className="space-y-2 border-b border-border p-[18px]">
      <h3 className="text-sm font-semibold">{t("branches.title")}</h3>
      <ul className="space-y-1">{branches.data.map((b) => (
        <li key={b.name} className="flex items-center gap-1 text-sm"><span dir="auto" title={b.name} className="me-auto min-w-0 truncate">{b.name}</span>
          <Button size="sm" variant="ghost" onClick={() => onCompare?.(b.name)} aria-label={t("branches.compare", { name: b.name })}>{t("compare.button")}</Button>
          <Button size="sm" variant="secondary" disabled={disabled || busy} onClick={() => void merge(b.name)} aria-label={t("branches.merge", { name: b.name })}>{t("branches.mergeShort")}</Button>
          <ToolMenu icon={MoreHorizontal} align="end" label={`${t("common:actions.more")}: ${b.name}`} disabled={busy} items={[{ key: "drop", icon: Trash2, label: t("branches.dropShort"), danger: true, onSelect: () => void drop(b.name) }]} /></li>))}</ul>
      {problem && <p role="alert" className="text-xs text-danger">{problem}</p>}
      <p className="text-xs text-muted">{t("branches.help")}</p>
    </section>
  );
}
