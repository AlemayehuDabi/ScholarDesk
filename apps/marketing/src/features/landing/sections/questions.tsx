import { Faq } from "@/components/ui/faq";
import type { PageContext } from "@/lib/page";

export function Questions({ t }: PageContext) {
  const { title, items } = t.landing.faq;
  return (
    <section className="section pt-0">
      <div className="wrap split">
        <h2 className="heading-2">{title}</h2>
        <Faq items={items} openFirst />
      </div>
    </section>
  );
}
