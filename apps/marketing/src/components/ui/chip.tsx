import type { ReactNode } from "react";
import clsx from "clsx";

/** A citation marker: the brass tag that always leads to a page. */
export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx("chip", className)}>{children}</span>;
}
