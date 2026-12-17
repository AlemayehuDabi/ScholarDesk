import type { ReactNode } from "react";
import clsx from "clsx";

/** A ruled table. The first cell of each row is its heading unless `plain` is set. */
export function DataTable({
  columns,
  rows,
  className,
  plain = false,
  hideFirstColumn = false,
}: {
  columns?: readonly ReactNode[];
  rows: readonly (readonly ReactNode[])[];
  className?: string;
  plain?: boolean;
  /** Keeps the first column's heading for screen readers only. */
  hideFirstColumn?: boolean;
}) {
  return (
    <table className={clsx("data-table", className)}>
      {columns && (
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={index} scope="col">
                {hideFirstColumn && index === 0 ? (
                  <span className="sr-only">{column}</span>
                ) : (
                  column
                )}
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, column) =>
              column === 0 && !plain ? (
                <th key={column} scope="row">
                  {cell}
                </th>
              ) : (
                <td key={column}>{cell}</td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
