import * as Popover from "@radix-ui/react-popover";
import { Library, Search } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Tip } from "@/components/tools";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useDocs, type DocRow } from "../library/hooks";

/** "PDF", from the file's name. */
const kindOf = (d: DocRow) => /\.([a-z0-9]{2,5})$/i.exec(d.original_name ?? "")?.[1]?.toUpperCase() ?? null;

/** The Library's documents to take facts from. The ones already chosen come first; rows do not move while choosing. */
function Documents({ chosen, onChange }: { chosen: string[]; onChange: (ids: string[]) => void }) {
  const { t, i18n } = useTranslation(["create", "library"]);
  const docs = useDocs(null);
  const [find, setFind] = useState("");
  const [before] = useState(() => new Set(chosen));
  const all = (docs.data ?? []).filter((d) => d.status !== "error").sort((a, b) => Number(before.has(b.id)) - Number(before.has(a.id)));
  const words = find.trim().toLocaleLowerCase();
  const shown = all.filter((d) => (d.title || d.original_name || "").toLocaleLowerCase().includes(words));
  const ready = shown.filter((d) => d.status === "ready").map((d) => d.id), every = ready.length > 0 && ready.every((id) => chosen.includes(id));
  const day = (d: DocRow) => { const at = new Date(d.created_at); return Number.isNaN(at.getTime()) ? null : new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(at); };
  if (docs.isError) return <div role="alert" className="space-y-3 p-4 text-[0.84375rem] leading-5"><p>{t("trouble.noAnswer")}</p><Button size="sm" variant="secondary" onClick={() => void docs.refetch()}>{t("slide.tryAgain")}</Button></div>;
  if (docs.data && all.length === 0) return <p className="p-4 text-[0.84375rem] leading-5 text-muted">{t("gallery.noSources")}</p>;
  return (
    <>
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Search aria-hidden className="size-4 shrink-0 text-muted" />
        <input value={find} dir="auto" aria-label={t("sources.search")} placeholder={t("sources.search")} onChange={(e) => setFind(e.target.value)} className="sd-bare h-7 min-w-0 flex-1 border-0 bg-transparent p-0 text-[0.84375rem] shadow-none outline-none focus:shadow-none" />
        <Button size="sm" variant="ghost" className="-me-1.5 px-2" disabled={ready.length === 0} onClick={() => onChange(every ? chosen.filter((id) => !ready.includes(id)) : [...new Set([...chosen, ...ready])])}>{t(every ? "sources.none" : "sources.all")}</Button>
      </div>
      <ul aria-busy={docs.isLoading} className="h-[232px] overflow-y-auto p-1">
        {shown.map((d) => {
          const on = chosen.includes(d.id), waiting = d.status !== "ready", name = d.title || d.original_name || "";
          return (
            <li key={d.id}>
              <label className={cn("flex items-start gap-2.5 rounded-tool px-2 py-1.5", waiting ? "opacity-60" : "cursor-pointer hover:bg-fill")}>
                <input type="checkbox" className="mt-[3px] accent-accent" aria-label={name} checked={on} disabled={waiting} onChange={() => onChange(on ? chosen.filter((x) => x !== d.id) : [...chosen, d.id])} />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="line-clamp-2 text-[0.84375rem] leading-[1.1875rem] [overflow-wrap:anywhere]">{name}</span>
                  <span className="flex flex-wrap gap-x-3 text-[0.75rem] leading-[1.0625rem] text-muted">{(waiting ? [t(`library:status.${d.status}`)] : [kindOf(d), d.pages && d.pages > 1 ? t("library:pages", { count: d.pages }) : null, day(d)]).filter(Boolean).map((x) => <span key={x}>{x}</span>)}</span>
                </span>
              </label>
            </li>
          );
        })}
        {docs.data && shown.length === 0 && <li className="px-2 py-3 text-[0.8125rem] text-muted">{t("sources.noMatch")}</li>}
      </ul>
    </>
  );
}

/** Which documents of the Library the AI may use. `compact` shows only the icon and how many are chosen. */
export function SourcePicker({ chosen, onChange, compact = false, disabled }: { chosen: string[]; onChange: (ids: string[]) => void; compact?: boolean; disabled?: boolean }) {
  const { t } = useTranslation("create");
  const n = chosen.length, label = n ? t("sources.count", { count: n }) : t("sources.add");
  const button = (
    <Popover.Trigger disabled={disabled} aria-label={label}
      className={cn("inline-flex h-tool min-w-tool shrink-0 items-center justify-center gap-1.5 rounded-tool px-2 text-[0.8125rem] text-text-2 hover:bg-fill hover:text-text disabled:opacity-40 data-[state=open]:bg-fill [&_svg]:size-4", !compact && "font-medium", n > 0 && "text-brass-ink hover:text-brass-ink")}>
      <Library aria-hidden />{compact ? n > 0 && <span className="tabular-nums">{n}</span> : label}
    </Popover.Trigger>
  );
  return (
    <Popover.Root>
      {compact ? <Tip label={label} side="top">{button}</Tip> : button}
      <Popover.Portal>
        <Popover.Content align="start" side={compact ? "top" : "bottom"} sideOffset={8} collisionPadding={8} aria-label={t("gallery.sources")}
          className="sd-menu z-50 w-[340px] max-w-[calc(100vw-16px)] overflow-hidden rounded-[10px] bg-surface shadow-float outline-none">
          <Documents chosen={chosen} onChange={onChange} />
          <p className="border-t border-border px-3 py-2 text-[0.78125rem] leading-[1.125rem] text-muted">{t("gallery.sourcesHelp")}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
