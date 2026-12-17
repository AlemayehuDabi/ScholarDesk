import { Ram } from "@/features/product/ram";
import type { PageContext } from "@/lib/page";

export function Laptop({ locale, t }: PageContext) {
  const { title, lead, note } = t.landing.laptop;
  return (
    <section className="section section-leaf" id="laptop">
      <div className="wrap">
        <Ram locale={locale} t={t} title={title} lead={lead} />
        <p className="small muted mt-8.5">{note}</p>
      </div>
    </section>
  );
}
