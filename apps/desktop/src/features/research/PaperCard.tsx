import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { streamJob } from "@/lib/sse";
import type { Paper } from "./types";

type State = "idle" | "adding" | "added" | "queued" | "ref" | "error";

/** One search result with its actions: add the free copy to the library, queue it for later, keep as a reference. */
export function PaperCard({ paper }: { paper: Paper }) {
  const { t } = useTranslation("research");
  const qc = useQueryClient();
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const who = paper.authors.length > 3 ? `${paper.authors.slice(0, 3).join(", ")} ${t("papers.etAl")}` : paper.authors.join(", ");

  const add = async () => {
    setState("adding"); setError("");
    try {
      const id = unwrap(await (await api()).POST("/api/v1/online/fetch", { body: { paper, collection_id: null } })).jobId;
      let failed: string | null = null;
      await streamJob(id, { onError: (e, cancelled) => { if (!cancelled) failed = e; } });
      if (failed) { setError(failed); setState("error"); return; }
      setState("added");
      void qc.invalidateQueries({ queryKey: ["library"] });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setState("error"); }
  };
  const queue = async () => {
    try {
      await (await api()).POST("/api/v1/online/queue", { body: { kind: "download", payload: { paper } } });
      setState("queued");
      void qc.invalidateQueries({ queryKey: ["online-queue"] });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setState("error"); }
  };
  const keep = async () => {
    await (await api()).POST("/api/v1/research/references", { body: { csl: paper.csl ?? { title: paper.title }, project_id: null, raw: null } });
    setState("ref");
  };

  return (
    <li className="space-y-1.5 rounded-xl border border-border bg-surface p-4">
      <h3 className="read text-[1.15rem] font-medium leading-snug">{paper.url ? <a href={paper.url} target="_blank" rel="noreferrer" className="text-accent underline">{paper.title}</a> : paper.title}</h3>
      <p className="text-sm text-muted">{[who, paper.year, paper.venue].filter(Boolean).join(" · ")}</p>
      <div className="flex flex-wrap gap-1">
        {paper.pdf_url && <Badge tone="ok">{t("papers.openAccess")}</Badge>}
        {paper.sources.map((s) => <Badge key={s}>{s}</Badge>)}
        {paper.doi && <Badge>{paper.doi}</Badge>}
      </div>
      {paper.abstract && (
        <p className={`text-sm ${open ? "" : "line-clamp-3"}`}>
          {paper.abstract} <button type="button" className="text-accent underline" onClick={() => setOpen(!open)}>{open ? t("papers.less") : t("papers.more")}</button>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={state === "adding" || state === "added"} onClick={() => void add()}>{state === "adding" ? t("papers.adding") : state === "added" ? t("papers.inLibrary") : t("papers.add")}</Button>
        <Button size="sm" variant="secondary" disabled={state === "queued"} onClick={() => void queue()}>{state === "queued" ? t("papers.queued") : t("papers.queue")}</Button>
        <Button size="sm" variant="ghost" disabled={state === "ref"} onClick={() => void keep()}>{state === "ref" ? t("papers.refSaved") : t("papers.saveRef")}</Button>
      </div>
      {state === "error" && <p role="alert" className="text-sm text-danger">{error}</p>}
    </li>
  );
}
