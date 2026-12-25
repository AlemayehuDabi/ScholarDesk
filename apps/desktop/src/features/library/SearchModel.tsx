import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ToolButton } from "@/components/tools";
import { Button, ProgressBar } from "@/components/ui";
import { useEmbeddingStatus } from "./hooks";
import { downloadModel, stopModel, useWork } from "./work";

const INDEXING = 0.8; // from here on the documents are prepared for it (models/embedding.py)

/** One quiet line at the foot of the documents while the search model is missing: what it is good for, and the way to
 *  get it. The same line then says how far it is, or what went wrong. */
export function SearchModel() {
  const { t, i18n } = useTranslation("library");
  const qc = useQueryClient(), status = useEmbeddingStatus(), { state, value, error, jobId } = useWork((s) => s.model);
  if (!status.data || (status.data.installed && state === "idle")) return null;
  const size = (part: number) => new Intl.NumberFormat(i18n.language, { style: "unit", unit: "megabyte", maximumFractionDigits: 0 }).format((status.data.size_bytes * part) / 1e6);
  const get = () => void downloadModel(() => Promise.all([qc.invalidateQueries({ queryKey: ["models", "embedding"] }), qc.invalidateQueries({ queryKey: ["library"] })]));
  const says = value < INDEXING ? t("model.loading", { done: size(value / INDEXING), size: size(1) }) : t("model.preparing");
  // The reason comes in the person's language when the backend knows it. Of the technical ones, all but a full disk mean the connection broke.
  const why = /no space|errno 28/i.test(error ?? "") ? t("model.full") : error && !/connection|errno|http|timed? ?out|failed to fetch|checksum/i.test(error) ? error : t("model.offline");
  return (
    <footer className="flex min-h-status shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-surface px-(--edge) py-1 text-[0.8125rem] leading-[1.125rem] text-muted">
      {state === "running" ? <>
        <span role="status" className="tabular-nums">{says}</span>
        <span className="w-40"><ProgressBar value={value} label={says} /></span>
        {/* only while the file arrives: stopping later would leave the search index half rebuilt, and nothing finishes it */}
        {value < INDEXING && <Button size="sm" variant="ghost" className="ms-auto" disabled={!jobId} onClick={() => void stopModel()}>{t("common:actions.stop")}</Button>}
      </> : state === "failed" ? <>
        <span role="alert" className="min-w-0 flex-1 text-danger">{t("model.failed")} {why}</span>
        <Button size="sm" variant="secondary" onClick={get}>{t("common:actions.retry")}</Button>
      </> : state === "done" ? <>
        <span role="status" className="min-w-0 flex-1">{t("model.done")}</span>
        <ToolButton icon={X} label={t("common:actions.close")} onClick={() => useWork.setState((s) => ({ model: { ...s.model, state: "idle" } }))} className="size-7" />
      </> : <>
        <span id="model-offer" className="min-w-0 flex-1">{t("model.offer")}</span>
        <Button size="sm" variant="secondary" aria-describedby="model-offer" onClick={get}>{t("model.get", { size: size(1) })}</Button>
      </>}
    </footer>
  );
}
