import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** What to go back to: a menu that opened the window is gone by then, so its button. */
function returnTo(el: Element | null): HTMLElement | null {
  const button = el?.closest("[role=menu]")?.getAttribute("aria-labelledby");
  return (button && document.getElementById(button)) || (el as HTMLElement | null);
}

/** Accessible modal: moves focus in, keeps Tab inside, closes on Escape, and puts focus back where it was. */
export function Dialog({ label, onClose, className = "", frame, children }: { label: string; onClose: () => void; className?: string; /** Its size, when it is worked out. */ frame?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [cameFrom] = useState(() => returnTo(document.activeElement)); // before anything in here takes the focus
  useEffect(() => {
    const node = ref.current, before = document.activeElement as HTMLElement | null;
    const opener = node?.contains(before) ? cameFrom : returnTo(before); // a field with autoFocus has the focus already
    // A field to fill in, or the window itself: starting on its Close button would open that button's tip.
    if (!node?.contains(before)) (node?.querySelector<HTMLElement>("[data-autofocus],[autofocus],input:not([hidden]),textarea,select,[role=combobox]") ?? node)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // An open dropdown (Select) handles Escape itself: it closes the list, not the dialog behind it.
        if (document.querySelector('[role="combobox"][aria-expanded="true"]')) return;
        e.stopPropagation(); closeRef.current(); return;
      }
      if (e.key !== "Tab" || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) { e.preventDefault(); return; }
      const a = items[0]!, z = items[items.length - 1]!;
      if (e.shiftKey && (document.activeElement === a || document.activeElement === node)) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); opener?.focus?.(); };
  }, [cameFrom]);
  return (
    <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1a16]/45 p-4 backdrop-blur-[2px]">
      <div ref={ref} tabIndex={-1} style={frame} className={`outline-none ${className}`}>{children}</div>
    </div>
  );
}
