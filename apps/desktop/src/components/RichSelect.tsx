import * as RadixSelect from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

export interface RichOption<T extends string = string> {
  value: T;
  label: string;
  /** One quiet line under the name (what it is for). */
  hint?: string;
  /** A small tag next to the name, e.g. "New". */
  badge?: string;
  /** A third line in italics, e.g. a sample reference. */
  sample?: string;
  /** Thumbnail shown in the list. */
  thumb: ReactNode;
  /** Thumbnail shown in the closed field (defaults to `thumb`). */
  triggerThumb?: ReactNode;
}

// "" is a real choice in some lists (e.g. "use my default"); Radix reserves it for "nothing chosen".
const EMPTY = "__empty__";
const encode = (v: string) => (v === "" ? EMPTY : v);
const decode = (v: string) => (v === EMPTY ? "" : v);

/** A dropdown whose field and options carry a small preview (a thumbnail), a name and a hint. `layout="grid"` lays the
 *  options out as a gallery of cards (arrows move in two dimensions); `"list"` as rows. Same keyboard model and
 *  focus treatment as `Select`; `label` names the field for assistive technology. */
export function RichSelect<T extends string>({ value, onChange, options, label, layout = "list", columns = 5, head, disabled, id }: {
  value: T;
  onChange: (value: T) => void;
  options: readonly RichOption<T>[];
  label: string;
  layout?: "list" | "grid";
  columns?: number;
  head?: ReactNode;
  disabled?: boolean;
  id?: string;
}) {
  useTranslation(); // re-render on language change so `dir` is current
  const dir = document.documentElement.dir === "rtl" ? "rtl" : "ltr";
  const selected = options.find((o) => o.value === value) ?? options[0];
  const grid = layout === "grid";

  // Radix moves through options linearly; in a gallery Up/Down must jump a whole row.
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!grid) return;
    const step = e.key === "ArrowDown" ? columns : e.key === "ArrowUp" ? -columns
      : e.key === "ArrowRight" ? (dir === "rtl" ? -1 : 1) : e.key === "ArrowLeft" ? (dir === "rtl" ? 1 : -1) : 0;
    if (!step) return;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]:not([data-disabled])')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = items[at + step];
    e.preventDefault(); e.stopPropagation();
    if (at >= 0 && next) next.focus();
  };

  return (
    <RadixSelect.Root value={encode(value)} onValueChange={(v) => onChange(decode(v) as T)} disabled={disabled} dir={dir}>
      <RadixSelect.Trigger
        id={id} aria-label={selected ? `${label}: ${selected.label}` : label}
        className={cn(
          "sd-select-trigger flex min-h-16 w-full items-center gap-3 rounded-[15px] border border-border-strong bg-surface py-2 ps-2.5 pe-3.5 text-start text-text",
          "transition-[border-color,box-shadow] hover:border-muted data-[state=open]:border-brass data-[state=open]:shadow-[0_0_0_3px_var(--brass-wash)]",
          "disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-border-strong",
        )}
      >
        {selected && <span className="shrink-0" aria-hidden>{selected.triggerThumb ?? selected.thumb}</span>}
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="flex items-center gap-2 text-[0.9375rem] font-semibold"><span className="truncate">{selected?.label}</span>{selected?.badge && <Tag>{selected.badge}</Tag>}</span>
          {selected?.hint && <span className="truncate text-[0.78125rem] text-muted">{selected.hint}</span>}
        </span>
        <RadixSelect.Icon asChild>
          <ChevronDown aria-hidden className="size-[18px] shrink-0 text-muted transition-transform duration-150 [[data-state=open]>&]:rotate-180" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper" align="start" sideOffset={8} collisionPadding={14}
          className={cn(
            "sd-select-content z-[70] max-h-[min(34rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[18px] border border-border bg-surface shadow-float",
            grid ? "w-[min(50rem,var(--radix-select-content-available-width))]" : "w-[min(29rem,var(--radix-select-content-available-width))]",
          )}
        >
          <RadixSelect.Viewport onKeyDown={onGridKey} className={cn(grid ? "p-3.5" : "p-2")}>
            {head && <div className="px-1 pb-2.5 text-[0.78125rem] text-muted">{head}</div>}
            <div className={cn(grid ? "grid gap-2.5" : "grid gap-0.5")} style={grid ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}>
              {options.map((o) => (
                <RadixSelect.Item
                  key={o.value} value={encode(o.value)} data-value={o.value} textValue={o.label}
                  className={cn(
                    "relative cursor-default select-none text-text-2 outline-none transition-colors data-[highlighted]:text-text",
                    grid
                      ? "flex flex-col gap-1.5 rounded-[14px] border border-border p-1.5 data-[highlighted]:border-border-strong data-[highlighted]:bg-surface-2 data-[state=checked]:border-brass data-[state=checked]:bg-brass-wash data-[state=checked]:shadow-[0_0_0_3px_var(--brass-wash)]"
                      : "flex items-center gap-3 rounded-xl p-2 pe-3 data-[highlighted]:bg-surface-2 data-[state=checked]:bg-brass-wash",
                  )}
                >
                  <span className={cn(grid && "block")} aria-hidden>{o.thumb}</span>
                  <span className={cn("flex min-w-0 flex-1 flex-col leading-snug", grid && "px-1 pb-1")}>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold text-text">
                      <RadixSelect.ItemText>{o.label}</RadixSelect.ItemText>
                      {o.badge && <Tag>{o.badge}</Tag>}
                    </span>
                    {o.hint && <span className="text-[0.75rem] font-normal text-muted">{o.hint}</span>}
                    {o.sample && <span className="mt-0.5 truncate font-serif text-[0.78125rem] font-normal italic text-text-2">{o.sample}</span>}
                  </span>
                  <RadixSelect.ItemIndicator className={cn("grid size-[22px] shrink-0 place-items-center rounded-full bg-brass text-white", grid && "absolute end-3 top-3 shadow")}>
                    <Check aria-hidden className="size-3" strokeWidth={3.2} />
                  </RadixSelect.ItemIndicator>
                </RadixSelect.Item>
              ))}
            </div>
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return <span className="rounded-full border border-brass-rule bg-brass-wash px-[7px] text-[0.59375rem] font-semibold uppercase leading-4 tracking-[.07em] text-brass-ink">{children}</span>;
}
