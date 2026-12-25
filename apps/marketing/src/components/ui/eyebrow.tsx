import type { ReactNode } from "react";
import clsx from "clsx";

/** A section's small-capitals label, with an optional chapter number before it. */
export function Eyebrow({
  number,
  foil = false,
  children,
}: {
  number?: string;
  /** Brass label, for bookcloth only. */
  foil?: boolean;
  children: ReactNode;
}) {
  return (
    <p className={clsx("eyebrow", foil && "eyebrow-foil")}>
      {number && <b>{number}</b>}
      {children}
    </p>
  );
}
