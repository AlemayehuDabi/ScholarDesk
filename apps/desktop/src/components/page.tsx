import { ArrowLeft, X, type LucideIcon } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink } from "react-router-dom";
import { cn } from "@/lib/cn";
import { useSeconds } from "@/lib/seconds";
import { Dialog } from "./Dialog";
import { Notice, PanelHead, Tip, ToolButton } from "./tools";
import { Button, ProgressBar } from "./ui";

/* The frame every page shares (D-031): one 48px bar that names the page and holds its actions, a body that scrolls,
   and at most one side panel. Lists are rows between thin lines, never cards. */

/** The page's bar: the way back (if there is one), its name, its tabs, and its actions at the end. */
export function PageBar({ title, back, tabs, children }: { title: string; back?: { to: string; label: string }; tabs?: ReactNode; children?: ReactNode }) {
  return (
    <header className={cn("flex shrink-0 items-center gap-2 border-b border-border bg-surface pe-3 ps-5 [container-type:inline-size]", tabs ? "min-h-bar flex-wrap" : "h-bar")}>
      {back && (
        <Tip label={back.label}>
          <Link to={back.to} aria-label={back.label} className="-ms-3 grid size-tool place-items-center rounded-tool text-muted hover:bg-fill hover:text-text">
            <ArrowLeft className="size-4 rtl:scale-x-[-1]" aria-hidden />
          </Link>
        </Tip>
      )}
      <h1 dir="auto" title={title} className={cn("title-serif truncate text-[1.1875rem] leading-6", tabs ? "shrink-0" : "min-w-0")}>{title}</h1>
      {tabs}
      {children && <div className="ms-auto flex shrink-0 items-center gap-1.5 ps-2">{children}</div>}
    </header>
  );
}

const WIDTHS = { list: "max-w-[1080px]", form: "max-w-[720px]", full: "max-w-none" } as const;

/** A page: its bar, a body that scrolls on its own, and optionally a side panel (`SidePanel`) beside it.
 *  `width="full"` with `flush` hands the whole body to the page (a reader, a table, a conversation). */
export function Page({ bar, panel, width = "list", flush = false, className, children }: {
  bar: ReactNode; panel?: ReactNode; width?: keyof typeof WIDTHS; flush?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <div className="flex h-full min-w-0 flex-col">
      {bar}
      <div className="flex min-h-0 flex-1">
        {flush ? <div className={cn("flex min-w-0 flex-1 flex-col overflow-hidden", className)}>{children}</div> : (
          <div className="min-w-0 flex-1 overflow-y-auto">
            <div className={cn("mx-auto px-8 pb-16 pt-6 max-[1000px]:px-5", WIDTHS[width], className)}>{children}</div>
          </div>
        )}
        {panel}
      </div>
    </div>
  );
}

/** The one panel beside a page. Its opener is a pressed ToolButton in the bar; it can also be closed from here. */
export function SidePanel({ title, onClose, actions, className, children }: { title: string; onClose: () => void; actions?: ReactNode; className?: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <aside aria-label={title} className={cn("flex w-panel shrink-0 flex-col border-s border-border bg-surface", className)}>
      <PanelHead title={title}>{actions}<ToolButton icon={X} label={t("actions.close")} onClick={onClose} /></PanelHead>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}

export interface TabItem<T extends string = string> { value: T; label: string; /** A small number after the name. */ count?: number }
const strip = "ms-3 flex h-full min-w-0 overflow-x-auto [scrollbar-width:none] @max-[46rem]:order-last @max-[46rem]:-ms-2.5 @max-[46rem]:h-10 @max-[46rem]:w-full";
const tab = "relative flex h-full shrink-0 items-center @max-[46rem]:h-10 gap-1.5 whitespace-nowrap px-2.5 text-[0.84375rem] transition-colors after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-t-full";
const tabOn = "font-medium text-text after:bg-brass", tabOff = "text-muted hover:text-text";
const Count = ({ n }: { n?: number }) => (n ? <span className="text-[0.75rem] tabular-nums text-muted">{n}</span> : null);

/** The page's views, in its bar. With `value`/`onChange` they are tabs of this page (arrow keys move between them);
 *  the panel they show needs `id={`panel-${value}`}` and `role="tabpanel"`. */
export function Tabs<T extends string>({ label, items, value, onChange }: { label: string; items: readonly TabItem<T>[]; value: T; onChange: (v: T) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent) => {
    const rtl = document.documentElement.dir === "rtl", i = items.findIndex((x) => x.value === value);
    const to = { ArrowRight: i + (rtl ? -1 : 1), ArrowLeft: i + (rtl ? 1 : -1), Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const n = (to + items.length) % items.length;
    onChange(items[n]!.value);
    box.current?.querySelectorAll<HTMLElement>("[role=tab]")[n]?.focus();
  };
  return (
    <div ref={box} role="tablist" aria-label={label} onKeyDown={move} data-scroll-x className={strip}>
      {items.map((x) => (
        <button key={x.value} type="button" role="tab" id={`tab-${x.value}`} aria-selected={x.value === value} aria-controls={x.value === value ? `panel-${x.value}` : undefined} tabIndex={x.value === value ? 0 : -1}
          onClick={() => onChange(x.value)} className={cn(tab, "sd-inside", x.value === value ? tabOn : tabOff)}>{x.label}<Count n={x.count} /></button>
      ))}
    </div>
  );
}

/** The same row when every view has its own address. */
export function TabLinks({ label, items }: { label: string; items: readonly { to: string; label: string; end?: boolean; count?: number }[] }) {
  return (
    <nav aria-label={label} data-scroll-x className={strip}>
      {items.map((x) => (
        <NavLink key={x.to} to={x.to} end={x.end} className={({ isActive }) => cn(tab, "sd-inside", isActive ? tabOn : tabOff)}>{x.label}<Count n={x.count} /></NavLink>
      ))}
    </nav>
  );
}

/** Rows between thin lines. */
export const List = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => (
  <ul aria-label={label} className={cn("divide-y divide-border border-y border-border", className)}>{children}</ul>
);

/** One thing in a list. The whole row opens it (`to` or `onOpen`); what stands in `children` keeps its own clicks.
 *  `lead` is a small picture or icon, `sub` the second line, `end` a short fact at the end, `note` anything that needs
 *  the full width under the two lines (progress, an error). */
export function Row({ title, to, onOpen, lead, sub, end, note, current, className, children }: {
  title: string; to?: string; onOpen?: () => void; lead?: ReactNode; sub?: ReactNode; end?: ReactNode; note?: ReactNode; current?: boolean; className?: string; children?: ReactNode;
}) {
  const name = "block w-fit max-w-full truncate text-start text-[0.90625rem] font-medium leading-5 text-text outline-offset-4 after:absolute after:inset-0";
  return (
    <li className={cn("relative px-2 transition-colors", (to || onOpen) && "hover:bg-fill", current && "bg-accent-wash", className)}>
      <div className="flex min-h-14 items-center gap-3 py-2">
        {lead && <span className="shrink-0">{lead}</span>}
        <div className="min-w-0 flex-1">
          {to ? <Link to={to} dir="auto" title={title} aria-current={current || undefined} className={name}>{title}</Link>
            : onOpen ? <button type="button" onClick={onOpen} dir="auto" title={title} className={cn(name, "max-w-full")}>{title}</button>
            : <span dir="auto" title={title} className="block w-fit max-w-full truncate text-[0.90625rem] font-medium leading-5">{title}</span>}
          {sub && <div className="truncate text-[0.8125rem] leading-[1.125rem] text-muted">{sub}</div>}
        </div>
        {end && <span className="shrink-0 text-[0.8125rem] tabular-nums text-muted">{end}</span>}
        {children && <div className="relative z-10 flex shrink-0 items-center gap-1">{children}</div>}
      </div>
      {note && <div className="relative z-10 pb-3 text-[0.8125rem] leading-5">{note}</div>}
    </li>
  );
}

/** Nothing here yet: what this place is for, and the one thing to do next. */
export function Empty({ title, body, action, className }: { title: string; body?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mx-auto flex max-w-[46ch] flex-col items-center px-4 py-16 text-center", className)}>
      <h2 className="title-serif text-[1.3125rem] leading-7">{title}</h2>
      {body && <p className="mt-1.5 text-[0.875rem] leading-[1.3125rem] text-muted">{body}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** Quiet lines where the rows will be. They appear only when loading takes more than a moment, and do not move. */
export function Loading({ label, rows = 5, className }: { label: string; rows?: number; className?: string }) {
  return (
    <div role="status" aria-label={label} className={cn("sd-late divide-y divide-border border-y border-border", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden className="flex h-14 flex-col justify-center gap-2 px-2">
          <span className="h-3 rounded-full bg-fill" style={{ width: `${46 - ((i * 13) % 22)}%` }} /><span className="h-2.5 w-1/5 rounded-full bg-fill" />
        </div>
      ))}
    </div>
  );
}

/** Something could not be loaded or done, and the way to try it again. */
export function Failed({ children, onRetry }: { children?: ReactNode; onRetry?: () => void }) {
  const { t } = useTranslation();
  return <div className="overflow-hidden rounded-[10px]"><Notice tone="danger" action={onRetry && <Button size="sm" variant="secondary" onClick={onRetry}>{t("actions.retry")}</Button>}>{children ?? t("errors.load")}</Notice></div>;
}

/** A job that is running: what it does now, for how long, how far it is, and Stop. */
export function Working({ label, value, since, onStop, className }: { label: string; value?: number; /** When the job began, if it began before this was on the screen. */ since?: number; onStop?: () => void; className?: string }) {
  const { t } = useTranslation();
  const [shown] = useState(() => Date.now());
  const seconds = useSeconds(since || shown);
  return (
    <div className={cn("flex items-center gap-4", className)}>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="flex items-baseline gap-2 text-[0.84375rem] leading-5"><span role="status" aria-live="polite" dir="auto" className="min-w-0 truncate">{label}</span><span aria-hidden className="shrink-0 text-[0.78125rem] tabular-nums text-muted">{t("status.seconds", { count: seconds })}</span></p>
        <ProgressBar value={value ?? 0} label={label} />
      </div>
      {onStop && <Button variant="secondary" onClick={onStop}>{t("actions.stop")}</Button>}
    </div>
  );
}

/** A window over the page: its name, a body that scrolls, and its buttons at the end of the foot. */
export function Window({ title, onClose, foot, width = "min(560px,100%)", className, children }: { title: string; onClose: () => void; foot?: ReactNode; width?: string; className?: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Dialog label={title} onClose={onClose} frame={{ width }} className="sd-rise flex max-h-full flex-col overflow-hidden rounded-2xl bg-surface shadow-float">
      <header className="flex min-h-14 shrink-0 items-center gap-3 border-b border-border py-2 pe-3 ps-5">
        <h2 dir="auto" className="title-serif min-w-0 text-[1.25rem] leading-7 [overflow-wrap:anywhere]">{title}</h2>
        <span className="ms-auto" /><ToolButton icon={X} label={t("actions.close")} onClick={onClose} />
      </header>
      <div className={cn("min-h-0 overflow-y-auto p-5", className)}>{children}</div>
      {foot && <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">{foot}</footer>}
    </Dialog>
  );
}

export interface Question { title: string; body?: string; /** The name of the action, on the button. */ action: string; danger?: boolean }
/** Asks before something that cannot be undone. `const [ask, asking] = useConfirm()`, render `{asking}` once, then
 *  `if (await ask({ title, body, action, danger: true })) …`. Replaces `window.confirm`. */
export function useConfirm(): [(q: Question) => Promise<boolean>, ReactNode] {
  const { t } = useTranslation();
  const [open, setOpen] = useState<(Question & { answer: (yes: boolean) => void }) | null>(null);
  const ask = (q: Question) => new Promise<boolean>((answer) => { setOpen({ ...q, answer }); });
  const say = (yes: boolean) => { open?.answer(yes); setOpen(null); };
  return [ask, open && (
    <Dialog label={open.title} onClose={() => say(false)} frame={{ width: "min(420px,100%)" }} className="sd-rise rounded-2xl bg-surface p-5 shadow-float">
      <h2 dir="auto" className="title-serif text-[1.1875rem] leading-[1.625rem] [overflow-wrap:anywhere]">{open.title}</h2>
      {open.body && <p dir="auto" className="mt-1.5 text-[0.875rem] leading-[1.3125rem] text-text-2 [overflow-wrap:anywhere]">{open.body}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" data-autofocus onClick={() => say(false)}>{t("actions.cancel")}</Button>
        <Button className={open.danger ? "bg-danger text-white hover:bg-danger/90 dark:text-[#1b0f0e]" : ""} onClick={() => say(true)}>{open.action}</Button>
      </div>
    </Dialog>
  )];
}

/** A small square with an icon, for the start of a row. */
export const RowIcon = ({ icon: Icon }: { icon: LucideIcon }) => <span aria-hidden className="grid size-8 place-items-center rounded-tool bg-fill text-text-2 [&_svg]:size-4"><Icon /></span>;
