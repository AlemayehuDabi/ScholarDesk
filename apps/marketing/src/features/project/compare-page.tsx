import { Check, Minus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { Icon } from "@/components/ui/icon";
import { PageHead } from "@/components/ui/page-head";
import { rich } from "@/i18n/rich";
import type { PageContext } from "@/lib/page";

export function ComparePage({ t }: PageContext) {
  const { title, lead, columns, rows, yes, no } = t.compare;
  const verdicts = [
    { icon: Check, ...yes },
    { icon: Minus, ...no },
  ];
  return (
    <>
      <PageHead title={title} lead={lead} titleClassName="max-w-[12em]" />
      <section className="wrap pb-section">
        <div className="scroll-x">
          <DataTable
            className="comparison min-w-[820px]"
            columns={columns}
            rows={rows.map((row) => row.map((cell) => rich(cell)))}
            hideFirstColumn
          />
        </div>
      </section>
      <section className="section section-leaf">
        <div className="wrap cols-2">
          {verdicts.map(({ icon, title: heading, items }) => (
            <div key={heading}>
              <h2 className="heading-2 mb-5.5">{heading}</h2>
              <ul className="icon-list">
                {items.map((item) => (
                  <li key={item}>
                    <Icon as={icon} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
