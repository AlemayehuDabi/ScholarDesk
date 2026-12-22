import { ChevronDown, Plus, Search } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useLocation } from "react-router-dom";
import { BrandMark } from "@/components/BrandMark";
import { StatusPill } from "@/components/StatusPill";
import { FEATURES, type FeatureModule, type RecentItem } from "@/features/registry";
import { cn } from "@/lib/cn";
import { useUi } from "@/stores/ui";

/** Every row: quiet by default, a light wash of the primary colour on hover, solid primary when current. */
const row = "flex items-center gap-3 rounded-[10px] px-2.5 py-2 text-[14.5px] font-medium text-text-2 transition-colors hover:bg-accent-wash hover:text-accent-wash-ink [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-muted hover:[&_svg]:text-accent-wash-ink";
const current = "bg-accent text-accent-contrast hover:bg-accent hover:text-accent-contrast [&_svg]:text-accent-contrast hover:[&_svg]:text-accent-contrast";
const square = "grid size-11 place-items-center p-0";

/** A tiny picture of the work in front of its title: a dark 16:9 slide or a white page. */
function Thumb({ kind }: { kind: RecentItem["thumb"] }) {
  if (kind === "slide") return <span className="block h-3 w-[18px] shrink-0 rounded-[3px] bg-[#14171a] ring-1 ring-black/10" aria-hidden />;
  if (kind === "page") return <span className="mx-[3px] block h-4 w-3 shrink-0 rounded-[2px] border border-border-strong bg-white" aria-hidden />;
  return null;
}

/** The current tab's recent work, opened beneath it like a dropdown and tied to it by a thin line. */
function RecentList({ useRecent, label }: { useRecent: () => RecentItem[]; label: string }) {
  const items = useRecent();
  const { pathname } = useLocation();
  if (items.length === 0) return null;
  return (
    <ul aria-label={label} className="mb-1 ms-[21px] mt-0.5 space-y-0.5 border-s border-border ps-2 motion-safe:animate-[sd-drop_.16s_ease-out]">
      {items.map((it) => {
        const on = pathname === it.to;
        return (
          <li key={it.id}>
            <Link to={it.to} aria-current={on ? "page" : undefined}
              className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] text-text-2 transition-colors hover:bg-accent-wash hover:text-accent-wash-ink",
                on && "bg-accent-wash font-medium text-accent-wash-ink")}>
              <Thumb kind={it.thumb} />
              <span className="truncate" dir="auto">{it.title}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function NavItem({ f, slim }: { f: FeatureModule; slim: boolean }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { to, labelKey, icon: Icon, end, alsoActive, useRecent } = f.nav!;
  const label = t(labelKey);
  const elsewhere = (alsoActive ?? []).some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const here = end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);
  return (
    <li>
      <NavLink to={to} end={end} aria-label={slim ? label : undefined} title={slim ? label : undefined} className={({ isActive }) => cn(row, slim && square, (isActive || elsewhere) && current)}>
        <Icon aria-hidden />
        {!slim && <span className="truncate">{label}</span>}
      </NavLink>
      {!slim && useRecent && (here || elsewhere) && <RecentList useRecent={useRecent} label={t("nav.recentIn", { area: label })} />}
    </li>
  );
}

/** A heading that folds its group away. In the icon-only sidebar it is a plain divider and the group stays open. */
function Group({ title, slim, children }: { title: string; slim: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  if (slim) return <><span className="my-2 block h-px w-7 self-center bg-border" aria-hidden />{children}</>;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mx-2.5 mb-1 mt-3 flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-text">
        <ChevronDown className={cn("size-3.5 transition-transform motion-reduce:transition-none", !open && "-rotate-90 rtl:rotate-90")} aria-hidden />
        {title}
      </button>
      {open && children}
    </div>
  );
}

/** The sidebar: white like the page, with search, a New chat button and folding groups (the areas of the app and what
 *  runs on this computer). The current tab opens its own recent work beneath it. Inside a workspace (`slim`) it folds to a strip of icons that still name themselves. */
export function Sidebar({ slim = false }: { slim?: boolean }) {
  const { t } = useTranslation();
  const features = useSyncExternalStore(FEATURES.subscribe, FEATURES.all).filter((f) => f.nav);
  const work = features.filter((f) => (f.nav!.group ?? "work") === "work");
  const system = features.filter((f) => f.nav!.group === "system");
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);
  const searchLabel = t("nav.search");
  const newLabel = t("nav.newChat");
  const named = (label: string) => (slim ? { "aria-label": label, title: label } : {});

  return (
    <div className={cn("flex h-full shrink-0 flex-col border-e border-border bg-surface", slim ? "w-16 items-center px-2.5 pt-4" : "w-[268px] px-3 pt-4")}>
      <Link to="/" {...named(t("app.name"))} className={cn("flex items-center gap-2.5 pb-3 text-text", slim ? "justify-center" : "px-2")}>
        <BrandMark />
        {!slim && <span className="title-serif text-[1.4rem] font-medium">{t("app.name")}</span>}
      </Link>

      <button
        type="button" onClick={() => setPaletteOpen(true)} {...named(searchLabel)}
        className={cn("mb-2 flex items-center gap-2 rounded-[10px] text-muted transition-colors hover:bg-accent-wash hover:text-accent-wash-ink",
          slim ? square : "w-full border border-border px-2.5 py-2 text-start text-[13.5px] hover:border-transparent")}
      >
        <Search className="size-4 shrink-0" aria-hidden />
        {!slim && <>
          <span className="flex-1 truncate">{searchLabel}</span>
          <kbd className="rounded border border-b-2 border-border bg-surface px-1.5 py-[2px] text-[11px] leading-none text-muted">Ctrl K</kbd>
        </>}
      </button>
      <Link
        to="/chat" {...named(newLabel)}
        className={cn("mb-1 flex items-center gap-2 rounded-[10px] bg-accent-wash font-semibold text-accent-wash-ink transition-colors hover:bg-accent hover:text-accent-contrast",
          slim ? square : "px-2.5 py-2 text-[14.5px]")}
      >
        <Plus className="size-[18px] shrink-0" aria-hidden />
        {!slim && newLabel}
      </Link>

      <nav aria-label="Main" className={cn("min-h-0 flex-1 overflow-y-auto pb-3", slim && "flex flex-col items-center")}>
        <Group title={t("nav.workspace")} slim={slim}>
          <ul className="space-y-0.5">{work.map((f) => <NavItem key={f.id} f={f} slim={slim} />)}</ul>
        </Group>
        {system.length > 0 && (
          <Group title={t("nav.system")} slim={slim}>
            <ul className="space-y-0.5">{system.map((f) => <NavItem key={f.id} f={f} slim={slim} />)}</ul>
          </Group>
        )}
      </nav>

      <div className={slim ? "pb-4 pt-2" : "-mx-3 border-t border-border px-5 py-3"}>
        {slim ? <StatusPill compact /> : <StatusPill row />}
      </div>
    </div>
  );
}
