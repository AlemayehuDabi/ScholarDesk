import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { Branches } from "../Branches";
import { useVersions, type VersionInfo } from "../hooks";
import { clock, day, entries, say, who, type Entry } from "./history";

/** Everything that happened to the deck, by day. Choosing a line shows the slides as they were then; restoring one makes
 *  a new version, so nothing is ever lost. */
export function HistoryPanel({ docId, current, stamp, viewing, disabled, onView, onRestore, onCompareBranch, onMerged }: {
  docId: string; current: number; stamp: string;
  /** The version shown on the slide instead of the deck as it is now. */
  viewing: number | null;
  disabled: boolean;
  onView: (v: VersionInfo | null) => void;
  onRestore: (version: number) => void;
  onCompareBranch: (name: string) => void;
  onMerged: () => void;
}) {
  const { t, i18n } = useTranslation("create");
  const { data, isError, refetch } = useVersions(docId, current, stamp);
  const [open, setOpen] = useState<number | null>(null); // the joined line whose single changes are shown
  if (isError && !data) return (
    <div role="alert" className="space-y-3 px-4 py-2 text-[0.84375rem] text-text-2"><p>{t("history.failed")}</p><Button size="sm" variant="secondary" onClick={() => void refetch()}>{t("slide.tryAgain")}</Button></div>
  );
  if (!data) return (
    <div role="status" className="space-y-4 px-4 py-2"><span className="sr-only">{t("history.loading")}</span>
      {[70, 55, 62, 48, 66].map((w) => <div key={w} aria-hidden className="space-y-1.5"><i className="block h-3 rounded bg-desk" style={{ width: `${w}%` }} /><i className="block h-2.5 w-1/3 rounded bg-desk" /></div>)}</div>
  );
  const list = entries(data);
  const row = (v: VersionInfo, icon: ReactNode, text: ReactNode, under: ReactNode, more?: ReactNode) => {
    const now = v.version === current, shown = viewing === null ? now : viewing === v.version;
    return (
      <div className={cn("group/row relative grid grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-lg px-2 py-2", shown ? "bg-brass-wash" : "hover:bg-fill")}>
        {icon}
        <div className="min-w-0">
          {/* the whole line is the button; what else it holds lies above it */}
          <button type="button" aria-pressed={shown} onClick={() => onView(now ? null : v)} className="block w-full text-start text-[0.84375rem] leading-5 text-text after:absolute after:inset-0 after:rounded-lg">{text}</button>
          <div className="text-[0.78125rem] leading-[1.125rem] text-muted">{under}</div>
          {more}
        </div>
        {now ? <span className="pt-px text-[0.78125rem] leading-5 text-brass-ink">{t("history.now")}</span>
          : <button type="button" disabled={disabled} aria-current={shown || undefined} aria-label={t("history.restoreAt", { when: clock(v.created_at, i18n.language) })} onClick={() => onRestore(v.version)}
              className="relative z-[1] h-7 rounded-tool bg-surface opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 aria-[current]:opacity-100 px-2.5 text-[0.78125rem] font-medium text-text shadow-[inset_0_0_0_1px_var(--border-strong)] hover:bg-fill disabled:pointer-events-none disabled:!opacity-0">{t("history.restore")}</button>}
      </div>
    );
  };
  const line = (e: Entry) => {
    const v = e.versions[0]!, { icon: Icon, text } = say(e, t, i18n.language, data), many = e.versions.length, wide = open === v.version;
    return (
      <li key={v.version}>
        {row(v, <Icon aria-hidden className="mt-0.5 size-4 justify-self-center text-muted" />, <span dir="auto">{text}</span>, <>
          {t("history.by", { who: who(v, t), when: clock(v.created_at, i18n.language) })}
          {many > 1 && <button type="button" aria-expanded={wide} onClick={() => setOpen(wide ? null : v.version)} className="relative z-[1] ms-2 rounded-sm underline decoration-border-strong underline-offset-[3px] hover:text-text hover:decoration-current">{t("history.changes", { count: many })}</button>}
        </>)}
        {wide && <ol className="mb-1 ms-[30px] border-s border-border ps-1">{e.versions.slice(1).map((x) => <li key={x.version}>{row(x, <i aria-hidden className="mt-2 size-1.5 justify-self-center rounded-full bg-border-strong" />, clock(x.created_at, i18n.language), null)}</li>)}</ol>}
      </li>
    );
  };
  const days = new Map<string, Entry[]>();
  for (const e of list) { const d = day(e.versions[0]!.created_at, i18n.language); days.set(d, [...(days.get(d) ?? []), e]); }
  return (
    <>
      <Branches docId={docId} current={current} disabled={disabled} onCompare={onCompareBranch} onMerged={onMerged} />
      <div className="px-2 pb-4">
        {[...days].map(([name, of]) => (
          <section key={name} aria-label={name}>
            <h3 className="px-2 pb-1 pt-3 font-sans text-[0.78125rem] font-medium text-muted">{name}</h3>
            <ol className="space-y-0.5">{of.map(line)}</ol>
          </section>
        ))}
      </div>
    </>
  );
}
