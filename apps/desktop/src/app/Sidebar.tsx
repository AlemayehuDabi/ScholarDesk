import { FileText, Presentation } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink } from "react-router-dom";
import { BrandMark } from "@/components/BrandMark";
import { StatusPill } from "@/components/StatusPill";
import { useDocuments } from "@/features/create/hooks";
import { FEATURES, type FeatureModule } from "@/features/registry";
import { cn } from "@/lib/cn";

const itemClass = "relative flex items-center gap-3 rounded-[5px] px-2.5 py-[7px] text-[15px] text-binding-text/85 hover:bg-binding-raised hover:text-binding-text [&_svg]:size-[17px] [&_svg]:shrink-0 [&_svg]:text-binding-muted";

function GroupHeading({ children }: { children: string }) {
  return <h2 className="px-2.5 pb-1.5 text-xs font-medium text-binding-muted">{children}</h2>;
}

function NavItem({ f }: { f: FeatureModule }) {
  const { t } = useTranslation();
  const { to, labelKey, icon: Icon, end } = f.nav!;
  return (
    <li>
      <NavLink
        to={to} end={end}
        className={({ isActive }) => cn(itemClass, isActive && "ribbon bg-binding-active font-medium text-binding-text [&_svg]:text-brass")}
      >
        <Icon aria-hidden />
        {t(labelKey)}
      </NavLink>
    </li>
  );
}

/** The binding-green sidebar: brand, the registered features, recent documents and engine status. */
export function Sidebar() {
  const { t } = useTranslation();
  const features = useSyncExternalStore(FEATURES.subscribe, FEATURES.all).filter((f) => f.nav);
  const work = features.filter((f) => (f.nav!.group ?? "work") === "work");
  const system = features.filter((f) => f.nav!.group === "system");
  const docs = useDocuments();
  const recent = [...(docs.data ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 3);
  return (
    <div className="spine relative flex h-full w-[252px] shrink-0 flex-col bg-binding text-binding-text">
      <Link to="/" className="flex items-center gap-2.5 px-5 pb-4 pt-[18px] text-[#f2f5f3]">
        <BrandMark />
        <span className="title-serif text-[1.45rem] font-medium">{t("app.name")}</span>
      </Link>
      <nav aria-label="Main" className="flex-1 space-y-[18px] overflow-y-auto px-3 pb-3">
        <ul className="space-y-0.5">{work.map((f) => <NavItem key={f.id} f={f} />)}</ul>
        {recent.length > 0 && (
          <div>
            <GroupHeading>{t("nav.recent")}</GroupHeading>
            <ul className="space-y-0.5">
              {recent.map((d) => (
                <li key={d.id}>
                  <Link to={`/create/${d.id}`} className={itemClass}>
                    {d.kind === "slides" ? <Presentation aria-hidden /> : <FileText aria-hidden />}
                    <span className="truncate" dir="auto">{d.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {system.length > 0 && (
          <div>
            <GroupHeading>{t("nav.system")}</GroupHeading>
            <ul className="space-y-0.5">{system.map((f) => <NavItem key={f.id} f={f} />)}</ul>
          </div>
        )}
      </nav>
      <div className="border-t border-binding-rule px-5 pb-4 pt-3">
        <StatusPill tone="binding" />
      </div>
    </div>
  );
}
