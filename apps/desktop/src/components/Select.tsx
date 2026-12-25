import * as RadixSelect from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

export type SelectOption<T extends string = string> = { value: T; label: string; disabled?: boolean };

// Radix reserves "" for "nothing chosen", but some of our lists have a real "" choice ("Keep as is"), so it is
// swapped for a token on the way in and back on the way out.
const EMPTY = "__empty__";
const encode = (v: string) => (v === "" ? EMPTY : v);
const decode = (v: string) => (v === EMPTY ? "" : v);

const SIZES = { sm: "h-7 px-2.5 text-[0.8125rem]", md: "h-9 px-3 text-sm" } as const;

/** The app's dropdown: a styled trigger and a floating, keyboard-navigable list (arrows, Home/End, type-ahead,
 *  Enter, Escape). Use it instead of a native `<select>`; it follows the theme and flips for right-to-left.
 *  Name it with a wrapping/`htmlFor` label (pass `id`) or with `aria-label`. */
export function Select<T extends string>({ value, onChange, options, size = "md", disabled, placeholder, id, className, "aria-label": ariaLabel }: {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  size?: keyof typeof SIZES;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
  className?: string;
  "aria-label"?: string;
}) {
  useTranslation(); // re-render when the language changes, so `dir` below is current
  const dir = document.documentElement.dir === "rtl" ? "rtl" : "ltr"; // kept in sync with the language by lib/i18n
  const selected = options.find((o) => o.value === value);
  return (
    <RadixSelect.Root value={encode(value)} onValueChange={(v) => onChange(decode(v) as T)} disabled={disabled} dir={dir}>
      <RadixSelect.Trigger
        id={id} aria-label={ariaLabel} title={selected?.label}
        className={cn(
          "sd-select-trigger [&>span:first-child]:min-w-0 inline-flex max-w-full items-center justify-between gap-2 rounded-control border border-border-strong bg-surface text-start text-text",
          "transition-[border-color,box-shadow] hover:border-muted data-[state=open]:border-brass data-[state=open]:shadow-[0_0_0_3px_var(--brass-wash)]",
          "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border-strong",
          SIZES[size], className,
        )}
      >
        <RadixSelect.Value>
          <span className={cn("block truncate", !selected && "text-muted")}>{selected?.label ?? placeholder ?? ""}</span>
        </RadixSelect.Value>
        <RadixSelect.Icon asChild>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted transition-transform duration-150 [[data-state=open]>&]:rotate-180" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper" sideOffset={6} collisionPadding={12}
          className="sd-select-content z-[70] max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] max-w-[min(28rem,var(--radix-select-content-available-width))] overflow-hidden rounded-card bg-quiet shadow-float"
        >
          <RadixSelect.Viewport className="p-1.5">
            {options.map((o) => (
              <RadixSelect.Item
                key={o.value} value={encode(o.value)} disabled={o.disabled} data-value={o.value}
                className="relative flex min-h-8 cursor-default select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-text-2 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-surface-2 data-[highlighted]:text-text data-[state=checked]:font-medium data-[state=checked]:text-text"
              >
                {/* Long titles wrap to two lines (they often share a prefix, so cutting the end would hide the difference);
                    [overflow-wrap:anywhere] also breaks unbroken strings such as file names. */}
                <RadixSelect.ItemText><span className="line-clamp-2 [overflow-wrap:anywhere]">{o.label}</span></RadixSelect.ItemText>
                <RadixSelect.ItemIndicator className="ms-auto shrink-0"><Check aria-hidden className="size-4 text-brass" /></RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
