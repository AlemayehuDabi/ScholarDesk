import * as Tooltip from "@radix-ui/react-tooltip";
import type { LucideIcon } from "lucide-react";
import { useRef, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/* The small controls of the working screens (D-027): one height (32px), one corner, and every icon says its name
   and its shortcut on hover and on keyboard focus. Sizes are tokens in index.css. */

const MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
const NAMES: Record<string, string> = MAC
  ? { mod: "⌘", shift: "⇧", alt: "⌥", up: "↑", down: "↓", backspace: "⌫" }
  : { mod: "Ctrl", shift: "Shift", alt: "Alt", up: "↑", down: "↓", backspace: "Backspace" };

/** "mod+shift+z" as it is printed on this computer's keyboard. */
export const shortcut = (keys: string): string =>
  keys.split("+").map((k) => NAMES[k] ?? (k.length === 1 ? k.toUpperCase() : k)).join(MAC ? "" : "+");

/** "mod+shift+z" in the form `aria-keyshortcuts` expects. */
const ariaKeys = (keys: string): string =>
  keys.split("+").map((k) => (k === "mod" ? (MAC ? "Meta" : "Control") : k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1))).join("+");

/** Shares one delay between neighbouring tips, so moving along a toolbar shows the next name at once. */
export const TipProvider = ({ children }: { children: ReactNode }) => <Tooltip.Provider delayDuration={500} skipDelayDuration={300}>{children}</Tooltip.Provider>;

/** A name (and shortcut) next to a control. The span catches the pointer, so a disabled control still says what it is. */
export function Tip({ label, keys, side = "bottom", children }: { label: string; keys?: string; side?: "top" | "bottom" | "left" | "right"; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild><span className="inline-flex shrink-0">{children}</span></Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side={side} sideOffset={6} collisionPadding={8} className="z-50 flex max-w-[260px] items-center gap-2 rounded-tool bg-text px-2 py-1 text-[12.5px] leading-[18px] text-bg">
          {label}{keys && <kbd dir="ltr" className="opacity-70">{shortcut(keys)}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** A toolbar button. Icon only by default; `showLabel` writes the name next to the icon and drops the tip unless
 *  there is a shortcut to tell; "wide" writes it only while the surrounding `@container/stage` has room.
 *  `pressed` makes it a toggle. */
export function ToolButton({ icon: Icon, label, showLabel = false, keys, pressed, side, className, ...props }: {
  icon: LucideIcon; label: string; showLabel?: boolean | "wide"; keys?: string; pressed?: boolean; side?: "top" | "bottom" | "left" | "right";
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children">) {
  const button = (
    <button
      type="button" aria-label={label} aria-pressed={pressed} aria-keyshortcuts={keys && ariaKeys(keys)}
      className={cn(
        "inline-flex h-tool shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-tool text-[13px] text-text-2 transition-colors hover:bg-fill hover:text-text disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4",
        showLabel ? "px-2.5" : "w-tool", showLabel === "wide" && "@max-[600px]/stage:w-tool @max-[600px]/stage:px-0", pressed && "bg-accent-wash text-accent-wash-ink hover:bg-accent-wash hover:text-accent-wash-ink", className,
      )}
      {...props}
    >
      <Icon aria-hidden />{showLabel === "wide" ? <span className="@max-[600px]/stage:hidden">{label}</span> : showLabel && label}
    </button>
  );
  return showLabel === true && !keys ? button : <Tip label={label} keys={keys} side={side}>{button}</Tip>;
}

export const ToolSeparator = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />;

/** Two or three choices of which one is on. Arrow keys move the choice, as in any radio group. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled, className }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent) => {
    const rtl = document.documentElement.dir === "rtl";
    const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
    if (!step || disabled) return;
    e.preventDefault();
    const next = (options.findIndex((o) => o.value === value) + step + options.length) % options.length;
    onChange(options[next]!.value);
    box.current?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
  };
  return (
    <div ref={box} role="radiogroup" aria-label={label} onKeyDown={move} className={cn("inline-flex h-tool rounded-tool bg-desk p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} disabled={disabled} onClick={() => onChange(o.value)}
          className={cn("min-w-0 grow basis-auto truncate rounded-[calc(var(--radius-tool)-1px)] px-2.5 text-[13px] font-medium transition-colors disabled:opacity-50", o.value === value ? "bg-surface text-text shadow-raised" : "text-muted hover:text-text")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The top row of a side panel: its name, then its own actions at the end. */
export const PanelHead = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="flex h-head shrink-0 items-center gap-1 pe-2 ps-4">
    <h2 className="min-w-0 truncate font-sans text-[14px] font-semibold">{title}</h2>
    {children && <div className="ms-auto flex items-center gap-0.5">{children}</div>}
  </div>
);

/** One line about a problem or a state, with the button that fixes it. Errors are announced at once. */
export function Notice({ tone = "info", children, action }: { tone?: "info" | "danger"; children: ReactNode; action?: ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex items-center gap-3 px-4 py-2 text-[13.5px] leading-5 text-text", tone === "danger" ? "bg-danger-wash" : "bg-brass-wash")}>
      <span className="min-w-0 flex-1">{children}</span>{action}
    </div>
  );
}
