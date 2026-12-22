import type { PageContext } from "@/lib/page";

export function Problem({ t }: PageContext) {
  const { title, lead, columns, rows } = t.landing.problem;
  return (
    <section className="section section-leaf problem">
      <div className="wrap split">
        <div className="stack">
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
        </div>
        <table className="versus">
          <thead>
            <tr>
              {columns.map((column, index) => (
                <th key={column} scope="col">
                  {index === 0 ? <span className="sr-only">{column}</span> : column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.other}</td>
                <td>{row.ours}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
