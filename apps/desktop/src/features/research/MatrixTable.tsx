import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Tip } from "@/components/tools";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useSeconds } from "@/lib/seconds";
import { isolate } from "@/lib/bidi";
import { byline, isBlank, widthsOf } from "./matrix";
import type { Reading, Unsaved } from "./matrixRows";
import type { Matrix, MatrixCell, MatrixColumn, MatrixRow } from "./types";
import { useWhy } from "./why";

/** Where each matrix was scrolled to: a page opened in the reader leads back to the same place. */
const places = new Map<string, [number, number]>();

const line = "border-b border-border align-top";
const link = "relative z-[1] font-medium underline decoration-border-strong underline-offset-[3px] hover:decoration-current";
const quiet = "text-[0.78125rem] leading-[1.125rem]";

/** Arrow keys go from answer to answer; `data-at` is "row:column", and 0 is the button of the paper itself. */
function move(e: KeyboardEvent<HTMLElement>) {
  const [r, c] = ((e.target as HTMLElement).dataset.at ?? "").split(":").map(Number);
  if (r === undefined || c === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
  const ahead = document.documentElement.dir === "rtl" ? -1 : 1;
  const to = { ArrowUp: [r - 1, c], ArrowDown: [r + 1, c], ArrowLeft: [r, c - ahead], ArrowRight: [r, c + ahead] }[e.key];
  if (!to) return;
  const at = (n: number) => e.currentTarget.querySelector<HTMLElement>(`[data-at="${to[0]}:${n}"]`);
  const next = at(to[1]!) ?? (to[0] !== r ? at(0) : null); // a paper that could not be read has only its button
  if (!next) return;
  e.preventDefault();
  next.focus();
  next.scrollIntoView({ block: "nearest", inline: "nearest" }); // all of it: a browser is content when it sees a part
}

const Seconds = ({ since }: { since: number }) => { const { t } = useTranslation(); return <span aria-hidden className="tabular-nums">{t("status.seconds", { count: useSeconds(since) })}</span>; };

/** Papers against questions. It fills the page and scrolls inside itself; the questions and the papers stay in place. */
export function MatrixTable({ m, coming = [], making = false, readings, unsaved, inLibrary, onAgain, onCorrect, onGiveUp }: {
  m: Pick<Matrix, "id" | "name" | "columns" | "rows">;
  /** Papers of a matrix being made that are still to be read; the first of them is being read now. */
  coming?: { id: string; title: string }[];
  /** Nothing can be corrected or read again until all of it is there. */
  making?: boolean;
  readings: Reading[];
  unsaved: Unsaved[];
  inLibrary: (docId: string) => boolean;
  onAgain: (row: MatrixRow) => void;
  onCorrect: (docId: string, key: string, text: string) => Promise<void>;
  onGiveUp: (docId: string, key: string) => void;
}) {
  const { t } = useTranslation("research");
  const box = useRef<HTMLDivElement>(null), corner = useRef<HTMLTableCellElement>(null), said = useRef<HTMLParagraphElement>(null);
  // settled when the matrix is opened, so that nothing moves while answers are corrected. In rem, like the text in
  // the table: both grow with the text size chosen in Settings
  const widths = useMemo(() => widthsOf(m.columns, m.rows).map((w) => w / 16), [m.id]), sum = widths.reduce((a, b) => a + b, 0); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { [box.current!.scrollLeft, box.current!.scrollTop] = places.get(m.id) ?? [0, 0]; }, [m.id]);
  // while there are more questions past the last edge, it fades: a column cut in half reads as "there is more"
  const [edge, setEdge] = useState<{ side: number; foot: number } | null>(null);
  const look = useCallback(() => {
    const el = box.current!, past = el.scrollWidth - el.clientWidth - Math.abs(el.scrollLeft) > 1; // negative from right to left
    const next = past ? { side: el.offsetWidth - el.clientWidth, foot: el.offsetHeight - el.clientHeight } : null; // beside the scrollbars
    setEdge((now) => (now?.side === next?.side && now?.foot === next?.foot ? now : next));
  }, []);
  // the questions take one line or two: what scrolls under them stops at their real edge
  useEffect(() => {
    const el = corner.current!, sizes = new ResizeObserver(() => { box.current?.style.setProperty("--head", `${el.offsetHeight}px`); look(); });
    for (const x of [el, box.current!, box.current!.querySelector("table")!]) sizes.observe(x);
    return () => sizes.disconnect();
  }, [look]);
  const head = "sticky top-0 border-b border-border-strong bg-bg py-2.5 text-start align-bottom text-[0.8125rem] font-medium leading-[1.125rem] text-text-2";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={box} id="matrix" role="region" aria-label={m.name} tabIndex={0} data-scroll-x onKeyDown={move} onScroll={(e) => { places.set(m.id, [e.currentTarget.scrollLeft, e.currentTarget.scrollTop]); look(); }}
        className="peer isolate min-h-0 flex-1 overflow-auto bg-bg !outline-none [--head:39px] [--paper:16.5rem] [container-type:inline-size] [scroll-padding-block-start:calc(var(--head)+4px)] [scroll-padding-inline-start:calc(var(--paper)+4px)] [scroll-padding-inline-end:40px] max-[1000px]:[--paper:13.25rem] min-[1600px]:[--paper:20rem]">
        <p ref={said} role="status" className="sr-only" />
        <table className="w-full table-fixed border-separate border-spacing-0 text-[0.875rem] leading-[1.3125rem]" style={{ minWidth: `calc(var(--paper) + ${sum}rem)` }}>
          <caption className="sr-only">{m.name}</caption>
          {/* the questions share the room that is left over; the paper column does not grow with them */}
          <colgroup><col style={{ width: "var(--paper)" }} />{m.columns.map((c, i) => <col key={c.key} style={{ width: `max(${widths[i]}rem, (100cqw - var(--paper)) * ${widths[i]! / sum})` }} />)}</colgroup>
          <thead><tr>
            <th ref={corner} scope="col" className={cn(head, "start-0 z-30 border-e border-e-border pe-3 ps-5")}>{t("matrix.paper")}</th>
            {m.columns.map((c) => <th key={c.key} scope="col" className={cn(head, "z-20 px-3.5")}><bdi className="[overflow-wrap:anywhere]">{c.label}</bdi></th>)}
          </tr></thead>
          <tbody>
            {m.rows.map((r, i) => (
              <Paper key={`${m.id} ${r.docId}`} r={r} at={i} columns={m.columns} making={making} known={inLibrary(r.docId)} reading={readings.find((x) => x.docId === r.docId)} unsaved={unsaved.filter((x) => x.docId === r.docId)}
                onAgain={() => onAgain(r)} onGiveUp={(key) => onGiveUp(r.docId, key)} onCorrect={async (key, text) => { await onCorrect(r.docId, key, text); if (said.current) said.current.textContent = t("matrix.cellSaved"); }} />
            ))}
            {coming.map((p, i) => (
              <tr key={p.id}>
                <Name title={p.title} quiet={i > 0}>{i === 0 && <p className={cn(quiet, "text-brass-ink")}>{t("matrix.readingNow")}</p>}</Name>
                {m.columns.map((c, n) => <td key={c.key} className={cn(line, "px-3.5 py-3")}>{i === 0 && <span aria-hidden className="block space-y-2.5 py-1">{[92, 78, 46].map((w) => <i key={w} className="block h-2 rounded-full bg-fill" style={{ width: `${w - ((n * 11) % 23)}%` }} />)}</span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edge && <div aria-hidden className="pointer-events-none absolute top-0 w-10 bg-linear-to-r from-transparent to-bg rtl:bg-linear-to-l" style={{ insetInlineEnd: edge.side, bottom: edge.foot }} />}
      {/* the ring of the focused table lies over it: the questions and papers that stay in place would hide an outline */}
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden border-2 border-brass peer-focus-visible:block" />
    </div>
  );
}

/** The paper of a row. It stays at the edge while the answers scroll, and in sight beside a very long one. */
const Name = ({ title, by, quiet: still = false, action, children }: { title: string; by?: string; quiet?: boolean; action?: ReactNode; children?: ReactNode }) => (
  <th scope="row" className={cn(line, "sticky start-0 z-10 border-e border-e-border bg-bg py-3 ps-5 text-start font-normal", action ? "pe-11" : "pe-3.5")}>
    <div className="sticky top-[calc(var(--head)+12px)]">
      {/* read in its own direction, so that a cut title ends where its words end, and set at the side of the interface */}
      <div dir="auto" title={title} className={cn("title-serif line-clamp-5 text-[0.96875rem] leading-[1.3125rem] [overflow-wrap:anywhere] [text-align:-webkit-match-parent]", still && "text-muted")}>{title}</div>
      {by && <p title={by} className="mt-0.5 line-clamp-3 text-[0.8125rem] leading-[1.125rem] text-muted [overflow-wrap:anywhere]">{by}</p>}
      {children && <div className="mt-1.5 space-y-1">{children}</div>}
      {action && <div className="absolute -end-9 -top-1">{action}</div>}
    </div>
  </th>
);

function Paper({ r, at, columns, making, known, reading, unsaved, onAgain, onCorrect, onGiveUp }: {
  r: MatrixRow; at: number; columns: MatrixColumn[]; making: boolean; known: boolean; reading: Reading | undefined; unsaved: Unsaved[];
  onAgain: () => void; onCorrect: (key: string, text: string) => Promise<void>; onGiveUp: (key: string) => void;
}) {
  const { t } = useTranslation("research"), why = useWhy();
  const busy = reading?.state === "reading" || reading?.state === "waiting", can = known && !making;
  // the buttons that read it again stay while it is read, so that the keyboard is not lost
  const again = () => { if (!busy) onAgain(); };
  // "Try again" goes with the failed row once the paper was read: the keyboard goes on from its first answer
  const row = useRef<HTMLTableRowElement>(null), tried = useRef(false);
  useEffect(() => { if (!r.error && tried.current) { tried.current = false; if (document.activeElement === document.body) row.current?.querySelector<HTMLElement>("[data-at]")?.focus({ preventScroll: true }); } }, [r.error]);
  const names = r.authors.split(";").map((x) => x.trim()).filter(Boolean);
  const name = (
    <Name
      title={r.title} by={byline(names.map(isolate), r.year, t("papers.etAl"))}
      action={can && !r.error && (
        <Tip label={t("matrix.again")}>
          <button type="button" data-at={`${at}:0`} aria-label={`${t("matrix.again")}: ${r.title}`} aria-disabled={busy || undefined} onClick={again}
            className="grid size-7 place-items-center rounded-tool text-muted opacity-0 transition-opacity hover:bg-fill hover:text-text focus-visible:opacity-100 group-focus-within/row:opacity-100 group-hover/row:opacity-100 aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:group-hover/row:opacity-40 aria-disabled:group-focus-within/row:opacity-40 aria-disabled:focus-visible:opacity-60 [@media(hover:none)]:opacity-100"><RefreshCw aria-hidden className="size-4" /></button>
        </Tip>
      )}
    >
      {!known && <p className={cn(quiet, "text-muted")}>{t("matrix.gone")}</p>}
      {reading?.state === "waiting" && <p className={cn(quiet, "text-muted")}>{t("matrix.waiting")}</p>}
      {reading?.state === "reading" && <p role="status" className={cn(quiet, "text-brass-ink")}>{t("matrix.readingNow")} <Seconds since={reading.since} /></p>}
    </Name>
  );
  if (r.error) return (
    <tr ref={row}>
      {name}
      <td colSpan={columns.length} className={cn(line, "py-3")}>
        <div className="sticky start-[calc(var(--paper)+14px)] ms-3.5 flex w-fit max-w-[560px] items-start gap-4">
          <div role={reading?.state === "failed" ? "alert" : undefined} className={cn("min-w-0 [overflow-wrap:anywhere]", busy && "opacity-40")}>
            <p className="text-danger">{t("matrix.failedRow")}</p>
            <p dir="auto" className="text-[0.8125rem] leading-[1.125rem] text-muted">{why(reading?.error || r.error)}</p>
          </div>
          {can && <Button size="sm" variant="secondary" data-at={`${at}:0`} aria-label={`${t("common:actions.retry")}: ${r.title}`} aria-disabled={busy || undefined} onClick={() => { tried.current = true; again(); }} className="aria-disabled:cursor-default aria-disabled:opacity-50">{t("common:actions.retry")}</Button>}
        </div>
      </td>
    </tr>
  );
  return (
    <tr ref={row} className="group/row">
      {name}
      {columns.map((c, i) => (
        <Answer key={c.key} cell={r.cells[c.key]} at={`${at}:${i + 1}`} label={`${t("matrix.editCell", { column: c.label })}, ${r.title}`} last={i > 0 && i === columns.length - 1} fixed={making || busy} dim={busy}
          page={(n) => { const what = t("matrix.openPage", { n }); return known ? <Link to={`/reader/${r.docId}?page=${n}`} title={what} aria-label={`${what}, ${r.title}`} className={cn(chip, "pointer-events-auto relative text-brass-ink transition-colors hover:bg-brass-wash hover:underline")}>{JOIN}{t("matrix.page", { n })}</Link> : <span className={cn(chip, "text-muted")}>{JOIN}{t("matrix.page", { n })}</span>; }}
          lost={unsaved.find((x) => x.key === c.key)} onSave={(text) => onCorrect(c.key, text)} onGiveUp={() => onGiveUp(c.key)} />
      ))}
    </tr>
  );
}

const chip = "ms-1 whitespace-nowrap rounded-[4px] px-1 py-0.5 text-[0.78125rem] font-medium tabular-nums";
/** No line ends between an answer and its page. */
const JOIN = "\u2060";

/** One answer. It reads as text, looks like a field under the pointer, and becomes one in its place. Nothing typed is
 *  lost: leaving the field saves it, and what could not be saved stays there with the reason. */
function Answer({ cell, at, label, last, fixed, dim, lost, page, onSave, onGiveUp }: {
  cell: MatrixCell | undefined; at: string; label: string; last: boolean; fixed: boolean; dim: boolean; lost: Unsaved | undefined; page: (n: number) => ReactNode; onSave: (text: string) => Promise<void>; onGiveUp: () => void;
}) {
  const { t } = useTranslation("research"), why = useWhy();
  const kept = isBlank(cell?.text) ? "" : cell!.text;
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"read" | "edit" | "saving" | "saved">("read");
  const field = useRef<HTMLTextAreaElement>(null), button = useRef<HTMLButtonElement>(null), foot = useRef<HTMLDivElement>(null);
  const back = useRef(false); // the keyboard goes on from this answer
  const value = useId(); // what the button of the answer says after its name
  useLayoutEffect(() => {
    if (state === "edit") { const el = field.current!; el.focus(); el.setSelectionRange(el.value.length, el.value.length); foot.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }
    else if (back.current) { back.current = false; button.current?.focus(); }
  }, [state]);
  useEffect(() => { if (dim) { setState("read"); onGiveUp(); } }, [dim]); // eslint-disable-line react-hooks/exhaustive-deps -- the paper is read again: what could not be saved goes with the old answer
  useEffect(() => { if (state !== "saved") return; const id = setTimeout(() => setState("read"), 2500); return () => clearTimeout(id); }, [state]);

  const edit = () => { if (state !== "saving") { setDraft(lost?.text ?? kept); setState("edit"); } };
  const leave = () => { onGiveUp(); setState("read"); };
  const save = async (typed: string) => {
    const text = typed.trim();
    if (text === kept) { leave(); return; }
    setDraft(text); setState("saving");
    try { await onSave(text); setState("saved"); } catch { setState("read"); } // the reason comes back in `lost`
  };
  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") { back.current = true; leave(); }
    else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); back.current = true; void save(draft); }
  };

  if (state === "edit") return (
    <td className={cn(line, "relative")}>
      <span aria-hidden className="invisible block min-h-[45px] whitespace-pre-wrap px-3.5 py-3 [overflow-wrap:anywhere]">{draft}{"\u200b"}</span>
      <textarea ref={field} dir="auto" aria-label={label} maxLength={2000} value={draft} placeholder={t("matrix.notReported")} onChange={(e) => setDraft(e.target.value)} onKeyDown={keys}
        onBlur={() => { if (document.activeElement !== field.current) void save(draft); }} // not when only the window loses the focus
        className="sd-bare absolute inset-0 z-[1] size-full resize-none overflow-hidden border-0 bg-surface px-3.5 py-3 !shadow-[inset_0_0_0_2px_var(--brass)] [font:inherit] [overflow-wrap:anywhere]" style={{ textAlign: "match-parent" }} />
      {/* the room kept free at the end is for the fade: these buttons may stand under it without the table moving */}
      <div ref={foot} onMouseDown={(e) => e.preventDefault()} className={cn("absolute top-full z-20 mt-1.5 flex w-max [scroll-margin-block-end:8px] [scroll-margin-inline-end:-32px] items-center gap-1 rounded-[10px] border border-border-strong bg-surface p-1 ps-2.5 text-muted shadow-float", quiet, last ? "end-1" : "start-0")}>
        <span className="pe-2">{t("matrix.keys")}</span>
        <Button size="sm" variant="ghost" tabIndex={-1} onClick={() => { back.current = true; leave(); }}>{t("common:actions.cancel")}</Button>
        <Button size="sm" variant="secondary" tabIndex={-1} onClick={() => { back.current = true; void save(draft); }}>{t("common:actions.save")}</Button>
      </div>
    </td>
  );
  const failed = state === "read" ? lost : undefined;
  const text = state === "saving" ? draft : failed?.text ?? kept;
  const mark = state === "saving" ? t("matrix.saving") : state === "saved" ? t("matrix.cellSaved") : cell?.edited ? t("matrix.edited") : "";
  return (
    <td className={cn(line, "group/cell relative px-3.5 py-3", dim && "[&>p]:opacity-40")}>
      {!fixed && <button ref={button} type="button" data-at={at} aria-label={label} aria-describedby={value} onClick={edit} className="absolute inset-0 cursor-text !rounded-none !outline-offset-[-2px] transition-shadow group-hover/cell:bg-surface group-hover/cell:shadow-[inset_0_0_0_1px_var(--border-strong)]" />}
      <p id={value} className="pointer-events-none relative max-w-[68ch] whitespace-pre-line [overflow-wrap:anywhere]">
        {text ? <bdi>{text}{cell?.page ? page(cell.page) : null}</bdi>
          : cell?.edited || state === "saved" ? null : <span className="text-muted">{t("matrix.notReported")}</span>}
        {mark && <span className={cn("ms-1.5", quiet, state === "saved" ? "text-ok" : "text-muted")}>{mark}</span>}
      </p>
      {failed && <p role="alert" className={cn("relative mt-1.5 text-danger [overflow-wrap:anywhere]", quiet)}>{t("matrix.notSaved", { error: why(failed.error) })} <button type="button" onClick={() => void save(failed.text)} className={link}>{t("common:actions.retry")}</button></p>}
    </td>
  );
}
