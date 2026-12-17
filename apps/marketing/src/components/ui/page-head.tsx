import type { ReactNode } from "react";
import clsx from "clsx";

export function PageHead({
  title,
  lead,
  size = "display-2",
  className,
  titleClassName,
  children,
}: {
  title: string;
  lead?: string;
  size?: "display-1" | "display-2";
  className?: string;
  titleClassName?: string;
  children?: ReactNode;
}) {
  return (
    <header className={clsx("wrap page-head", className)}>
      <h1 className={clsx(size, titleClassName)}>{title}</h1>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </header>
  );
}
