import { useTranslation } from "react-i18next";
import { useUi } from "@/stores/ui";
import { BrandMark } from "./BrandMark";
import { Tip } from "./tools";

/** The lamp: opens the app's menu over the page, where the menu is folded or out of the way. */
export function Lamp() {
  const { t } = useTranslation();
  const { menuOpen, setMenuOpen } = useUi();
  return (
    <Tip label={t("nav.menu")}>
      <button id="app-menu" type="button" aria-label={t("nav.menu")} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className="grid size-9 place-items-center rounded-tool text-accent hover:bg-fill">
        <BrandMark className="size-[22px]" />
      </button>
    </Tip>
  );
}
