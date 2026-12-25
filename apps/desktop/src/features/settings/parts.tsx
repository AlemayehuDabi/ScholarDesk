import { Check } from "lucide-react";
import { useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Saving } from "./saving";

/* The pieces of the settings page. Text sizes are in rem here: the page that holds the text size setting has to
   follow it. */

export const label = "text-[0.90625rem] font-medium leading-snug", help = "text-[0.8125rem] leading-normal text-muted";

/** For a window that a section opens. A section is hidden when the address moves on (the palette, Back), and a window
 *  left inside it would be out of sight while it still held the keyboard. */
export const above = (node: ReactNode) => node && createPortal(node, document.querySelector("main") ?? document.body);

/** A button that waits is disabled, and a disabled button drops the focus. This hands it back when the work is done. */
export function keepFocus(work: Promise<unknown>, at = document.activeElement as HTMLElement | null): void {
  // a second click on a waiting button leaves the focus on what is around it
  void work.finally(() => setTimeout(() => { const now = document.activeElement; if (at?.isConnected && (now === document.body || now?.contains(at))) at.focus(); }, 50));
}

/** One part of the settings: its name, what it is for, then its rows. */
export function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="title-serif text-[1.25rem] leading-tight">{title}</h2>
      {intro && <p className="mt-2 max-w-[62ch] text-[0.875rem] leading-relaxed text-text-2">{intro}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Settings between thin lines. */
export const Rows = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cn("divide-y divide-border border-y border-border", className)}>{children}</div>;

/** One setting: what it is, what it does in plain words, and its control at the end. `id` ties the name to the control. */
export function Setting({ name, sub, id, note, children }: { name: string; sub?: ReactNode; id?: string; /** Anything that needs the full width under it. */ note?: ReactNode; children?: ReactNode }) {
  return (
    <div data-setting className="py-4">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          {id ? <label htmlFor={id} className={cn("block", label)}>{name}</label> : <p className={label}>{name}</p>}
          {sub && <p className={cn("mt-0.5 max-w-[56ch]", help)}>{sub}</p>}
        </div>
        {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
      </div>
      {note}
    </div>
  );
}

/** Under a setting that could not be saved: why, and the way to try it again. */
export function NotSaved({ of, className }: { of: Saving["failed"][keyof Saving["failed"]]; className?: string }) {
  const { t } = useTranslation();
  if (!of) return null;
  return (
    <p role="alert" className={cn("mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem] leading-normal text-danger", className)}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{of.text}</span>
      <Button size="sm" variant="secondary" onClick={(e) => {
        // the button goes away with the message: the focus goes to what it was about
        const at = e.currentTarget.closest("[data-setting]");
        of.again();
        setTimeout(() => (at?.querySelector<HTMLElement>("input:checked, [aria-pressed=true]") ?? at?.querySelector("input"))?.focus()); // once it shows the value again
      }}>{t("actions.retry")}</Button>
    </p>
  );
}

/** What was just done. */
export const Done = ({ className, children }: { className?: string; children: ReactNode }) => (
  <p role="status" className={cn("flex items-start gap-2 text-[0.875rem] leading-normal", className)}><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" /><span className="min-w-0 [overflow-wrap:anywhere]">{children}</span></p>
);

/** What is wrong with something that was just tried. */
export const Problem = ({ className, children }: { className?: string; children: ReactNode }) => <p role="alert" className={cn("text-[0.8125rem] leading-normal text-danger [overflow-wrap:anywhere]", className)}>{children}</p>;
