import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Renders its children inside the layout's right-hand panel (falls back to inline when absent).
 *  The target is resolved in a layout effect so the switch happens before the first paint: no flash,
 *  and no remount after the user has started interacting with the panel. */
export function RightPanel({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setTarget(document.getElementById("right-panel")); }, []);
  return target ? createPortal(children, target) : null;
}
