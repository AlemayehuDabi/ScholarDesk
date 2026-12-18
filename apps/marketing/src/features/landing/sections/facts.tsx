import type { PageContext } from "@/lib/page";

export function Facts({ t }: PageContext) {
  return (
    <section className="wrap">
      <dl className="facts">
        {t.landing.facts.map((fact) => (
          <div key={fact.title}>
            <dt>{fact.title}</dt>
            <dd>{fact.body}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
