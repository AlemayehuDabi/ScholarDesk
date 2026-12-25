import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Empty } from "@/components/page";
import { Button, SectionHead } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { saveExport } from "@/lib/saveExport";
import { isolate } from "@/lib/bidi";
import { useKeptJob } from "@/lib/kept";
import { Busy, Done, useHeldFocus } from "./parts";
import { useSay } from "./say";
import type { ExtractedTable, LibraryPaper, SavedFile } from "./types";

/** The tables of a PDF as real tables, each to save as a file that opens in Excel. */
export function PaperTables({ paper }: { paper: LibraryPaper }) {
  const { t } = useTranslation(["research", "common"]);
  const say = useSay(), { job, run, stop } = useKeptJob<{ tables: ExtractedTable[] }>(`tables:${paper.id}`);
  const tables = job.result?.tables, box = useHeldFocus<HTMLDivElement>();
  if (paper.mime !== "application/pdf") return <Empty title={t("tools.pdfOnly")} body={t("tools.pdfOnlyBody")} />;
  const find = () => void run(async () => unwrap(await (await api()).POST("/api/v1/library/{doc_id}/tables/extract", { params: { path: { doc_id: paper.id } } })).jobId);
  return (
    <div ref={box}>
      {job.status === "running" ? <Busy takeFocus label={t("tools.lookingTables")} since={job.since} onStop={() => void stop(true)} />
        : tables?.length ? (
          <>
            <SectionHead title={t("tools.tablesFound", { count: tables.length })} className="mb-1" />
            <div className="space-y-8">{tables.map((x) => <Table key={`${x.page}-${x.index}`} table={x} paper={paper} />)}</div>
          </>
        ) : tables ? <div role="status"><Empty title={t("tools.tablesNone")} body={t("tools.tablesNoneBody")} /></div> : (
          <Empty title={t("tools.tablesTitle")} body={t("tools.tablesHelp")} action={(
            <>
              <Button onClick={find}>{t("tools.findTables")}</Button>
              {job.status === "error" && <p role="alert" className="w-full text-[0.84375rem] leading-5 text-danger">{t("tools.tablesFailed")} {say(job.error)}</p>}
            </>
          )} />
        )}
    </div>
  );
}

/** While there are more columns past the last edge, that edge fades: a column cut in half reads as "there is more". */
function Sideways({ label, rtl, children }: { label: string; rtl: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [more, setMore] = useState(false);
  const look = useCallback(() => { const el = box.current!; setMore(el.scrollWidth - el.clientWidth - Math.abs(el.scrollLeft) > 1); }, []); // negative from right to left
  useEffect(() => {
    const sizes = new ResizeObserver(look);
    for (const x of [box.current!, box.current!.firstElementChild!]) sizes.observe(x);
    return () => sizes.disconnect();
  }, [look]);
  return (
    <div dir={rtl ? "rtl" : "ltr"} className="relative border-y border-border">
      {/* a wide table is scrolled with the arrow keys too */}
      <div ref={box} role="region" aria-label={label} tabIndex={0} data-scroll-x onScroll={look} className="overflow-x-auto">{children}</div>
      {/* the table may run the other way than the page, so the direction of the fade is the table's own */}
      {more && <span aria-hidden className="pointer-events-none absolute inset-y-0 end-0 w-12" style={{ background: `linear-gradient(to ${rtl ? "left" : "right"}, transparent, var(--bg))` }} />}
    </div>
  );
}

/** How many rows are shown before the rest is asked for. */
const FIRST = 12;
const NUMBER = /^[\s(<>≤≥=~≈±+\-−–*]*[\d.,٠-٩][\d.,\s٠-٩±×–−()/:-]*[%‰*†]*$/;

function Table({ table, paper }: { table: ExtractedTable; paper: LibraryPaper }) {
  const { t } = useTranslation("research");
  const say = useSay(), where = useId(), box = useHeldFocus<HTMLElement>();
  const [all, setAll] = useState(false);
  const [save, setSave] = useState<{ busy?: boolean; where?: string; error?: string }>({});
  const { header, rows, page, index } = table, rest = rows.length - FIRST, shown = all || rest < 3 ? rows : rows.slice(0, FIRST);
  // numbers are easier to compare when they end at the same place; short words stay on one line, long ones take about three
  const looks = useMemo(() => header.map((_, i) => {
    const cells = rows.flatMap((r) => r[i]?.trim() || []), longest = Math.max(0, ...cells.map((c) => c.length));
    return cells.length > 0 && cells.every((c) => NUMBER.test(c)) ? { className: "whitespace-nowrap text-end tabular-nums" } : { className: "text-start", style: { minWidth: `${(24 + Math.min(256, Math.max(7.2 * Math.min(longest, 16), 2.4 * longest))) / 16}rem` } };
  }), [header, rows]);
  const rtl = useMemo(() => /[\u0590-\u08ff]/.test(header.join("") + rows.slice(0, 3).flat().join("")), [header, rows]);
  const store = async () => {
    if (save.busy) return;
    setSave({ busy: true });
    try {
      const f = unwrap(await (await api()).POST("/api/v1/library/{doc_id}/tables/{page}/{index}/export-file", { params: { path: { doc_id: paper.id, page, index } } })) as unknown as SavedFile;
      setSave({ where: (await saveExport(f.file, f.filename, f.format)) ?? undefined });
    } catch (e) { setSave({ error: say(e) }); }
  };
  return (
    <section ref={box}>
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
        <Link id={where} to={`/reader/${paper.id}?page=${page}`} className="text-[0.875rem] font-medium underline decoration-border-strong underline-offset-[3px] hover:decoration-current">{t("library:page", { n: page })}</Link>
        <span className="flex flex-wrap gap-x-3 text-[0.8125rem] text-muted"><span>{t("tools.tableRows", { count: rows.length })}</span><span>{t("tools.tableColumns", { count: header.length })}</span></span>
        <div className="ms-auto flex min-w-0 items-center gap-3">
          {save.where && <Done>{t("tools.savedTo", { where: isolate(save.where) })}</Done>}
          <Button variant="secondary" aria-busy={save.busy} aria-describedby={where} onClick={() => void store()}>{t("tools.saveCsv")}</Button>
        </div>
      </div>
      {save.error && <p role="alert" className="pb-2 text-[0.84375rem] leading-5 text-danger">{t("tools.notSaved")} {save.error}</p>}
      <Sideways label={t("tools.tableOn", { n: page })} rtl={rtl}>
        <table className="min-w-full border-collapse text-[0.8125rem] leading-[1.125rem]">
          <thead><tr className="border-b border-border-strong">{header.map((h, i) => <th key={i} scope="col" style={looks[i]?.style} className={cn("px-3 py-1.5 align-bottom font-semibold", looks[i]?.className, "whitespace-normal")}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-border">{shown.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={cn("px-3 py-1.5 align-top", looks[j]?.className)}>{c}</td>)}</tr>)}</tbody>
        </table>
      </Sideways>
      {shown.length < rows.length && <Button variant="ghost" size="sm" className="mt-1.5" onClick={() => setAll(true)}>{t("tools.allRows", { count: rows.length })}</Button>}
    </section>
  );
}
