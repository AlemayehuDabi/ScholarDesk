import { ChevronDown, PanelLeftClose, PanelLeftOpen, Plus, Search, ListChecks, Layers } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useLocation } from "react-router-dom";
import { BrandMark } from "@/components/BrandMark";
import { Lamp } from "@/components/Lamp";
import { StatusPill } from "@/components/StatusPill";
import { shortcut, Tip, ToolButton } from "@/components/tools";
import { FEATURES, type FeatureModule, type RecentItem } from "@/features/registry";
import { cn } from "@/lib/cn";
import { useUi } from "@/stores/ui";

/** Every row: quiet by default, a wash of the primary colour when current, and the brass ribbon that marks the place. */
const row = "relative flex h-9 items-center gap-2.5 rounded-tool px-2.5 text-[0.875rem] text-text-2 transition-colors hover:bg-fill hover:text-text [&_svg]:size-[17px] [&_svg]:shrink-0 [&_svg]:text-muted hover:[&_svg]:text-text";
const current = "ribbon bg-accent-wash font-medium text-accent-wash-ink hover:bg-accent-wash hover:text-accent-wash-ink [&_svg]:text-accent-wash-ink hover:[&_svg]:text-accent-wash-ink";
const square = "w-9 justify-center px-0";

/** A tiny picture of the work in front of its title: a dark 16:9 slide or a white page. */
function Thumb({ kind }: { kind: RecentItem["thumb"] }) {
  if (kind === "slide") return <span className="block h-3 w-[18px] shrink-0 rounded-[2px] bg-[#14171a] ring-1 ring-black/10 dark:ring-white/20" aria-hidden />;
  if (kind === "page") return <span className="mx-[3px] block h-4 w-3 shrink-0 rounded-[2px] border border-border-strong bg-white" aria-hidden />;
  if (kind === "quiz" || kind === "deck") { const Icon = kind === "quiz" ? ListChecks : Layers; return <span className="grid w-[18px] shrink-0 place-items-center text-muted" aria-hidden><Icon className="size-3.5" /></span>; }
  return null;
}

const isIn = (f: FeatureModule, pathname: string) => {
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  return (f.nav!.end ? pathname === f.nav!.to : under(f.nav!.to)) || (f.nav!.alsoActive ?? []).some(under);
};

function NavItem({ f, slim }: { f: FeatureModule; slim: boolean }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { to, labelKey, icon: Icon, end } = f.nav!;
  const label = t(labelKey);
  const link = (
    <NavLink to={to} end={end} aria-label={slim ? label : undefined} className={cn(row, slim && square, isIn(f, pathname) && current)}>
      <Icon aria-hidden />{!slim && <span className="truncate">{label}</span>}
    </NavLink>
  );
  return <li>{slim ? <Tip label={label} side="right">{link}</Tip> : link}</li>;
}

/** A small heading that folds its group away. */
function Group({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className={className}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-7 items-center gap-1 rounded-tool px-2.5 text-[0.78125rem] text-muted hover:text-text">
        {title}<ChevronDown className={cn("size-3.5 transition-transform motion-reduce:transition-none", !open && "-rotate-90 rtl:rotate-90")} aria-hidden />
      </button>
      {open && children}
    </div>
  );
}

/** The current area's recent work, under the areas, so the areas themselves never move. */
function Recent({ useRecent, label }: { useRecent: () => RecentItem[]; label: string }) {
  const items = useRecent();
  const { pathname } = useLocation();
  if (items.length === 0) return null;
  return (
    <Group title={label} className="mt-4">
      <ul aria-label={label}>
        {items.map((it) => (
          <li key={it.id}>
            <Link to={it.to} aria-current={pathname === it.to ? "page" : undefined} title={it.hint ? `${it.title} (${it.hint})` : it.title} className={cn("flex h-8 items-center gap-2.5 rounded-tool px-2.5 text-[0.8125rem] text-text-2 transition-colors hover:bg-fill hover:text-text", pathname === it.to && "bg-fill font-medium text-text")}>
              <Thumb kind={it.thumb} /><span className="truncate" dir="auto">{it.title}</span>{it.hint && <span className="sr-only">{` (${it.hint})`}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </Group>
  );
}

/** The app's menu: search, a new chat, the areas in one fixed order, the current area's recent work, and what runs on
 *  this computer at the foot. `slim` folds it to icons that say their names; the lamp then opens it over the page. */
export function Sidebar({ slim = false, onFold, onKeep }: { slim?: boolean; /** Shows the button that folds it to icons. */ onFold?: () => void; /** Over the page: shows the button that keeps it open beside the page. */ onKeep?: () => void }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const features = useSyncExternalStore(FEATURES.subscribe, FEATURES.all).filter((f) => f.nav);
  const work = features.filter((f) => (f.nav!.group ?? "work") === "work");
  const system = features.filter((f) => f.nav!.group === "system");
  const here = work.find((f) => f.nav!.useRecent && isIn(f, pathname));
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);
  const list = (of: FeatureModule[]) => <ul className={cn("space-y-0.5", slim && "flex flex-col items-center")}>{of.map((f) => <NavItem key={f.id} f={f} slim={slim} />)}</ul>;

  if (slim) return (
    <div className="flex h-full w-rail shrink-0 flex-col items-center border-e border-border bg-surface">
      <div className="grid h-bar shrink-0 place-items-center"><Lamp /></div>
      <ToolButton icon={Search} label={t("nav.search")} keys="mod+k" side="right" onClick={() => setPaletteOpen(true)} className="size-9" />
      <Tip label={t("nav.newChat")} side="right"><Link to="/chat" aria-label={t("nav.newChat")} className="grid size-9 place-items-center rounded-tool text-accent-wash-ink hover:bg-fill"><Plus aria-hidden className="size-[18px]" /></Link></Tip>
      <nav aria-label="Main" className="mt-2 flex min-h-0 w-full flex-1 flex-col justify-between gap-3 overflow-y-auto px-3 pb-3">{list(work)}{system.length > 0 && list(system)}</nav>
      <div className="pb-3"><StatusPill compact /></div>
    </div>
  );

  return (
    <div className="flex h-full w-menu shrink-0 flex-col border-e border-border bg-surface">
      <div className="flex h-bar shrink-0 items-center pe-2 ps-4">
        <Link to="/" className="flex min-w-0 items-center gap-2 text-text"><BrandMark className="size-[22px] text-accent" /><span className="title-serif truncate text-[1.125rem]">{t("app.name")}</span></Link>
        {onFold && <span className="ms-auto"><ToolButton icon={PanelLeftClose} label={t("nav.collapse")} onClick={onFold} className="rtl:[&_svg]:scale-x-[-1]" /></span>}
        {onKeep && <span className="ms-auto"><ToolButton icon={PanelLeftOpen} label={t("nav.expand")} onClick={onKeep} className="rtl:[&_svg]:scale-x-[-1]" /></span>}
      </div>
      <div className="space-y-1 px-3 pb-3">
        <button type="button" onClick={() => setPaletteOpen(true)} className="flex h-9 w-full items-center gap-2.5 rounded-tool border border-border px-2.5 text-start text-[0.84375rem] text-muted transition-colors hover:border-border-strong hover:text-text">
          <Search className="size-4 shrink-0" aria-hidden /><span className="flex-1 truncate">{t("nav.search")}</span><kbd dir="ltr" className="text-[0.75rem]">{shortcut("mod+k")}</kbd>
        </button>
        <Link to="/chat" className={cn(row, "font-medium text-accent-wash-ink [&_svg]:text-accent-wash-ink")}><Plus aria-hidden />{t("nav.newChat")}</Link>
      </div>
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-2">
        {list(work)}
        {here && <Recent key={here.id} useRecent={here.nav!.useRecent!} label={t("nav.recentIn", { area: t(here.nav!.labelKey) })} />}
        {system.length > 0 && <Group title={t("nav.system")} className="mt-auto pt-4">{list(system)}</Group>}
      </nav>
      <div className="flex h-11 shrink-0 items-center border-t border-border px-5"><StatusPill className="w-full" /></div>
    </div>
  );
}
