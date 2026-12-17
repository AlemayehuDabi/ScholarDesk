import type { ReactNode } from "react";

export const FIGURE_INK = "#2c3f37";

/** Diagrams keep their left-to-right geometry in every language; only the labels change. */
export function FigureSvg({
  width,
  height,
  label,
  children,
}: {
  width: number;
  height: number;
  label: string;
  children: ReactNode;
}) {
  return (
    <svg
      className="fig"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      direction="ltr"
      style={{ direction: "ltr" }}
    >
      {children}
    </svg>
  );
}
