import { Select } from "@/components/Select";
import { Dialog } from "@/components/Dialog";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import type { VersionInfo } from "@/features/create/hooks";
import { DiffText } from "./ReviewChanges";
import type { InlinePart } from "./types";

interface BlockEntry { blockId: string; status: "added" | "removed" | "changed" | "moved" | "unchanged"; before?: Record<string, unknown>; after?: Record<string, unknown>; inline?: InlinePart[] }
interface SectionEntry { sectionId: string; title: string; status: "added" | "removed" | "changed" | "moved" | "unchanged"; titleDiff?: InlinePart[]; notesDiff?: InlinePart[]; blocks: BlockEntry[] }
interface DiffResult { sections: SectionEntry[]; summary: Record<string, number>; from: number; to: number; wordsBefore: number; wordsAfter: number; meta: Record<string, unknown> }
interface BranchInfo { name: string; version: number }

const CITE = /\[@cite:[\w-]+\]/g;
const strip = (s: string) => s.replace(CITE, "").replace(/(\*\*|\*|`)/g, "");
/** A block as plain text, for showing whole added or removed blocks. */
export function blockText(b: Record<string, unknown> | undefined): string {
  if (!b) return "";
  if (typeof b.text === "string") return strip(b.text);
  if (Array.isArray(b.items)) return (b.items as string[]).map(strip).join("\n");
  if (b.type === "table") return [b.header as string[], ...(b.rows as string[][])].map((r) => r.join(" | ")).join("\n");
  if (b.type === "chart") return String(b.caption ?? (b.chart as { title?: string } | undefined)?.title ?? "chart");
  if (b.type === "equation") return String(b.latex ?? "");
  return String(b.caption ?? b.alt ?? b.type ?? "");
}

/** Side-by-side comparison of two versions (or branches) of a document: what was added, removed, changed. */
export function CompareDialog({ docId, current, initialFrom, initialTo, onClose }: { docId: string; current: number; initialFrom?: number; initialTo?: string; onClose: () => void }) {
  const { t, i18n } = useTranslation("create");
  const versions = useQuery({ queryKey: ["versions", docId, current], queryFn: async () => unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/versions", { params: { path: { doc_id: docId } } })) as unknown as VersionInfo[] });
  const branches = useQuery({ queryKey: ["branches", docId, current], queryFn: async () => unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/branches", { params: { path: { doc_id: docId } } })) as unknown as BranchInfo[] });
  const list = useMemo(() => versions.data ?? [], [versions.data]);
  const older = initialFrom ?? list.find((v) => v.version < current)?.version ?? current;
  const [a, setA] = useState(`v:${older}`);
  const [b, setB] = useState(initialTo ? `b:${initialTo}` : `v:${current}`);
  useEffect(() => { if (initialFrom === undefined && list.length > 1) setA(`v:${list.find((v) => v.version < current)?.version ?? current}`); }, [list, current, initialFrom]);
  const parse = (x: string) => (x.startsWith("b:") ? { v: 0, branch: x.slice(2) } : { v: Number(x.slice(2)), branch: undefined });
  const diff = useQuery({
    queryKey: ["diff", docId, a, b],
    queryFn: async () => {
      const pa = parse(a), pb = parse(b);
      return unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/diff", { params: { path: { doc_id: docId }, query: { a: pa.v, b: pb.v, branch_a: pa.branch, branch_b: pb.branch } } })) as unknown as DiffResult;
    },
  });
  const when = (iso: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  const options = [
    ...list.map((v) => ({ value: `v:${v.version}`, label: `${t("history.versionLabel", { n: v.version })} · ${when(v.created_at)}` })),
    ...(branches.data ?? []).map((br) => ({ value: `b:${br.name}`, label: t("compare.branch", { name: br.name }) })),
  ];
  const d = diff.data;
  const changed = d?.sections.filter((s) => s.status !== "unchanged") ?? [];
  // what is counted is what is listed: a new title, new notes and another layout are changes too
  const besides = changed.reduce((n, s) => n + (s.status !== "changed" ? 0 : (s.titleDiff ? 1 : 0) + (s.notesDiff ? 1 : 0) || (s.blocks.every((x) => x.status === "unchanged") ? 1 : 0)), 0);
  const badge = (s: string) => <Badge tone={s === "added" ? "ok" : s === "removed" ? "danger" : "brass"}>{t(`compare.status.${s}`)}</Badge>;
  return (
    <Dialog label={t("compare.title")} onClose={onClose} className="sd-rise flex max-h-full w-full max-w-4xl flex-col gap-4 overflow-hidden rounded-2xl bg-surface p-7 shadow-float">
        <div className="flex flex-wrap items-end gap-3">
          <h2 className="title-serif me-auto text-[1.5rem]">{t("compare.title")}</h2>
          <label className="text-sm"><span className="mb-1 block text-xs text-muted">{t("compare.from")}</span><Select size="sm" className="h-8 text-sm" value={a} onChange={setA} options={options} /></label>
          <label className="text-sm"><span className="mb-1 block text-xs text-muted">{t("compare.to")}</span><Select size="sm" className="h-8 text-sm" value={b} onChange={setB} options={options} /></label>
          <Button variant="ghost" onClick={onClose}>{t("export.close")}</Button>
        </div>
        {diff.isError && <p role="alert" className="flex items-center gap-3 text-sm text-danger">{t("compare.error")}<Button size="sm" variant="secondary" onClick={() => void diff.refetch()}>{t("slide.tryAgain")}</Button></p>}
        {diff.isLoading && <p role="status" className="text-sm text-muted">{t("compare.loading")}</p>}
        {d && (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
            <p role="status" className="text-sm text-muted">
              {changed.length === 0 && Object.keys(d.meta).length === 0 ? t("compare.same") : t("compare.summary", { added: d.summary.added ?? 0, removed: d.summary.removed ?? 0, changed: (d.summary.changed ?? 0) + besides })}
              {" · "}{t("compare.words", { before: d.wordsBefore, after: d.wordsAfter })}
            </p>
            {changed.map((s) => (
              <section key={s.sectionId} aria-label={s.title} className="rounded-card bg-quiet p-4">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">{s.titleDiff ? <DiffText parts={s.titleDiff} /> : s.title || t("refine.untitled")}{badge(s.status)}</h3>
                {s.notesDiff && <div className="mb-2"><p className="text-xs text-muted">{t("editor.notes")}</p><DiffText parts={s.notesDiff} /></div>}
                <ul className="space-y-2">
                  {s.blocks.filter((x) => x.status !== "unchanged").map((x) => (
                    <li key={x.blockId} className={`grid gap-3 rounded-lg border bg-surface p-3 md:grid-cols-2 ${x.status === "added" ? "border-ok/50" : x.status === "removed" ? "border-danger/50" : "border-border"}`}>
                      {x.status === "changed" ? (
                        <>
                          <p className="whitespace-pre-wrap text-sm text-muted">{blockText(x.before)}</p>
                          <DiffText parts={x.inline ?? []} />
                        </>
                      ) : x.status === "added" ? (<><span className="text-xs text-muted">{badge("added")}</span><p className="whitespace-pre-wrap text-sm">{blockText(x.after)}</p></>)
                        : x.status === "removed" ? (<><p className="whitespace-pre-wrap text-sm line-through">{blockText(x.before)}</p><span className="text-xs text-muted">{badge("removed")}</span></>)
                        : <p className="text-sm text-muted md:col-span-2">{t("compare.moved")}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Dialog>
  );
}
