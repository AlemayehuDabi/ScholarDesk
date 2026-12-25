import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { shortcut, Tip } from "./tools";

export interface MenuItem {
  key: string; label: string; icon?: LucideIcon; keys?: string; checked?: boolean; disabled?: boolean; danger?: boolean; onSelect: () => void;
}
/** Items, with a thin line where `null` stands. */
export type MenuItems = (MenuItem | null)[];

const pointer = typeof window === "undefined" ? undefined : window;

function Content({ items, align = "start" }: { items: MenuItems; align?: "start" | "center" | "end" }) {
  const checks = items.some((i) => i?.checked !== undefined);
  return (
    <Dropdown.Portal>
      {/* keeps the text selection of the editor the menu acts on */}
      <Dropdown.Content align={align} sideOffset={6} collisionPadding={8} onCloseAutoFocus={(e) => { if (pointer?.document.activeElement?.closest("[contenteditable=true]")) e.preventDefault(); }}
        className="sd-menu z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[180px] max-w-[300px] overflow-y-auto rounded-[10px] bg-surface p-1 shadow-float">
        {items.map((i, n) => i === null ? <Dropdown.Separator key={n} className="mx-1 my-1 h-px bg-border" /> : (
          <Dropdown.Item key={i.key} disabled={i.disabled} onSelect={i.onSelect}
            className={cn("flex min-h-8 cursor-default select-none items-center gap-2.5 rounded-tool px-2.5 py-1 text-[0.84375rem] text-text-2 outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-fill data-[highlighted]:text-text [&_svg]:size-4 [&_svg]:shrink-0", i.danger && "text-danger data-[highlighted]:text-danger")}>
            {i.icon ? <i.icon aria-hidden /> : checks ? <Check aria-hidden className={i.checked ? "" : "invisible"} /> : null}
            <span className="min-w-0 flex-1 truncate">{i.label}</span>
            {i.checked && i.icon && <Check aria-hidden className="text-brass" />}
            {i.checked && <span className="sr-only">✓</span>}
            {i.keys && <kbd dir="ltr" className="text-[0.75rem] text-muted">{shortcut(i.keys)}</kbd>}
          </Dropdown.Item>
        ))}
      </Dropdown.Content>
    </Dropdown.Portal>
  );
}

const useDir = () => { useTranslation(); return document.documentElement.dir === "rtl" ? "rtl" as const : "ltr" as const; };

/** A toolbar button that opens a list of actions. With `value` it reads as a choice ("Bulleted list ⌄"). */
export function ToolMenu({ label, icon: Icon, value, items, disabled, align, className }: {
  label: string; icon?: LucideIcon; value?: ReactNode; items: MenuItems; disabled?: boolean; align?: "start" | "center" | "end"; className?: string;
}) {
  const trigger = (
    // the text being edited keeps the focus while the menu is opened with the mouse
    <Dropdown.Trigger disabled={disabled} aria-label={label} onMouseDown={(e) => e.preventDefault()}
      className={cn("inline-flex h-tool shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-tool text-[0.8125rem] text-text-2 transition-colors hover:bg-fill hover:text-text disabled:opacity-40 data-[state=open]:bg-fill [&_svg]:size-4", value === undefined ? "w-tool" : "px-2.5 disabled:opacity-70", className)}>
      {Icon && <Icon aria-hidden />}
      {value !== undefined && <><span className="min-w-0 truncate">{value}</span><ChevronDown aria-hidden className="!size-3.5 shrink-0 text-muted" /></>}
    </Dropdown.Trigger>
  );
  return <Dropdown.Root modal={false} dir={useDir()}>{value === undefined ? <Tip label={label}>{trigger}</Tip> : trigger}<Content items={items} align={align} /></Dropdown.Root>;
}

/** The same list where the pointer is (right-click). */
export function PointMenu({ at, label, items, onClose }: { at: { x: number; y: number }; label: string; items: MenuItems; onClose: () => void }) {
  return (
    <Dropdown.Root open modal={false} dir={useDir()} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dropdown.Trigger aria-label={label} tabIndex={-1} className="pointer-events-none fixed size-0 opacity-0" style={{ left: at.x, top: at.y }} />
      <Content items={items} />
    </Dropdown.Root>
  );
}
