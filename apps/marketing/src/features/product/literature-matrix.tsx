import clsx from "clsx";
import type { Dictionary } from "@/i18n/dictionary";
import { rich } from "@/i18n/rich";

/**
 * Five papers compared side by side. A table that fits the page on wide screens; on narrower
 * ones each paper becomes a card, and every cell carries its column name to say what it is.
 */
export function LiteratureMatrix({ t }: { t: Dictionary }) {
  const { label, columns, rows } = t.demos.matrix;
  return (
    <div className="matrix-frame" role="region" aria-label={label}>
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
                <td
                  key={index}
                  data-label={columns[index + 1]}
                  className={clsx(!cell.includes("<chip>") && "matrix-empty")}
                >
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
