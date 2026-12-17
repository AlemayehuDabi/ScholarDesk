import clsx from "clsx";
import type { Dictionary } from "@/i18n/dictionary";
import { rich } from "@/i18n/rich";

export function LiteratureMatrix({ t }: { t: Dictionary }) {
  const { label, columns, rows } = t.demos.matrix;
  return (
    <div className="matrix-scroll" tabIndex={0} role="region" aria-label={label}>
      <table className="matrix">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.author}>
              <th scope="row">
                <bdi lang="en">{row.title}</bdi>
                <small>{row.author}</small>
              </th>
              {row.cells.map((cell, index) => (
                // A cell without a page is one the paper says nothing about.
                <td key={index} className={clsx(!cell.includes("<chip>") && "matrix-empty")}>
                  {rich(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
