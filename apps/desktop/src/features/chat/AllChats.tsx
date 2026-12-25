import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { SearchBox } from "@/components/fields";
import { Failed, Loading, SidePanel } from "@/components/page";
import { ToolButton } from "@/components/tools";
import { cn } from "@/lib/cn";
import { when } from "@/lib/when";
import { useChats, type ChatSummary } from "./hooks";
import { kindOf } from "./kinds";

const AGES = ["today", "week", "earlier"] as const;
/** How old a chat is, in days of the calendar: one from yesterday evening is not from today. */
export function ageOf(iso: string | undefined, now = new Date()): (typeof AGES)[number] {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = iso ? Math.round((day(now) - day(new Date(iso))) / 86_400_000) : Infinity;
  return days <= 0 ? "today" : days < 7 ? "week" : "earlier";
}

/** Every chat, by age and with its kind; the latest comes first. */
export function AllChats({ current, onDelete, onClose }: { current?: string; onDelete: (chat: ChatSummary) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation("chat");
  const chats = useChats(), [find, setFind] = useState("");
  const sought = find.trim().toLocaleLowerCase(), all = chats.data ?? [], found = all.filter((c) => c.title.toLocaleLowerCase().includes(sought));
  const row = (c: ChatSummary) => {
    const kind = kindOf(c.mode), here = c.id === current;
    return (
      <li key={c.id} className={cn("group/row relative grid grid-cols-[16px_minmax(0,1fr)] gap-x-2.5 rounded-lg px-2 py-2 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-brass", here ? "bg-accent-wash" : "hover:bg-fill")}>
        <kind.icon aria-hidden className={cn("mt-0.5 size-4", here ? "text-accent-wash-ink" : "text-muted")} />
        <div className="min-w-0">
          <Link to={`/chat/${c.id}`} title={c.title} aria-current={here ? "page" : undefined} className="sd-bare line-clamp-2 text-start text-[0.84375rem] leading-5 text-text [overflow-wrap:anywhere] after:absolute after:inset-0"><bdi>{c.title}</bdi></Link>
          <div className="flex items-center gap-2 text-[0.78125rem] leading-[1.125rem] text-muted">
            <span className="min-w-0 truncate">{t(kind.name)}</span>
            {/* the date makes room for Delete while the row is in use */}
            <span className="relative ms-auto shrink-0">
              <span className="transition-opacity group-focus-within/row:opacity-0 group-hover/row:opacity-0">{when(c.created_at, i18n.language)}</span>
              <span className="absolute -end-1 top-1/2 z-[1] flex -translate-y-1/2 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100"><ToolButton icon={Trash2} label={`${t("deleteChat")}: ${c.title}`} side="left" onClick={() => onDelete(c)} className="size-7 hover:text-danger [&_svg]:size-3.5" /></span>
            </span>
          </div>
        </div>
      </li>
    );
  };
  return (
    <SidePanel title={t("allChats")} onClose={onClose}>
      {all.length > 0 && <div className="sticky top-0 z-10 bg-surface px-4 pb-2 pt-1"><SearchBox label={t("searchChats")} value={find} onChange={setFind} /></div>}
      {chats.isError && !chats.data ? <div className="px-4"><Failed onRetry={() => void chats.refetch()} /></div>
        : chats.isPending ? <Loading label={t("loading")} className="mx-4" />
        : found.length === 0 ? <p role="status" className="px-4 pt-1 text-[0.84375rem] leading-5 text-muted">{t(all.length ? "noChats" : "chatsEmpty")}</p>
        : <div className="px-2 pb-4">{AGES.map((age) => {
            const of = found.filter((c) => ageOf(c.created_at) === age);
            return of.length > 0 && <section key={age} aria-label={t(`group.${age}`)}><h3 className="px-2 pb-1 pt-3 font-sans text-[0.78125rem] font-medium text-muted">{t(`group.${age}`)}</h3><ul className="space-y-0.5">{of.map(row)}</ul></section>;
          })}</div>}
    </SidePanel>
  );
}
