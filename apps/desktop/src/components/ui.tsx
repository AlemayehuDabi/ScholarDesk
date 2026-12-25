import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** Buttons in Astryx's manner, as the chat page draws them: no outline, a soft fill for secondary actions, its
 *  control corners and heights. Kept as a native button so every caller keeps its children, ref and `disabled`. */
const button = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-contrast hover:bg-accent-hover",
        secondary: "bg-fill text-text hover:bg-fill-strong",
        ghost: "text-text-2 hover:bg-fill hover:text-text",
        danger: "bg-fill text-danger hover:bg-danger-wash",
      },
      size: { sm: "h-7 px-3 text-[0.8125rem]", md: "h-8 px-3.5", lg: "h-10 px-5 text-[0.9375rem]", icon: "size-8" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export function Button({
  className,
  variant,
  size,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button>) {
  return <button type={type} className={cn(button({ variant, size }), className)} {...props} />;
}

/** Progress is always brass: the one colour that says "something is moving". */
export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div
      role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}
      className="h-1 w-full overflow-hidden rounded-full bg-surface-2"
    >
      <div className="h-full rounded-full bg-brass transition-[width]" style={{ width: `${pct}%` }} />
    </div>
  );
}

const badge = cva("inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium [&_svg]:size-3", {
  variants: {
    tone: {
      neutral: "bg-surface-2 text-text-2",
      ok: "bg-ok-wash text-ok",
      brass: "bg-brass-wash text-brass-ink",
      danger: "bg-danger-wash text-danger",
      outline: "bg-fill text-text-2",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>) {
  return <span className={cn(badge({ tone }), className)} {...props} />;
}

/** Small heading row used above a group of content inside a page. */
export function SectionHead({ title, action, className }: { title: string; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-2.5 flex min-h-tool flex-wrap items-center gap-x-3 gap-y-1", className)}>
      <h2 className="title-serif min-w-0 text-[1.0625rem] leading-6">{title}</h2>
      {action && <div className="ms-auto flex shrink-0 items-center gap-1 text-[0.8125rem] text-muted">{action}</div>}
    </div>
  );
}
