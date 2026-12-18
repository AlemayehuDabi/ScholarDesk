import type { PageContext } from "@/lib/page";

export function Start({ t }: PageContext) {
  const { title, steps } = t.landing.start;
  return (
    <section className="section">
      <div className="wrap">
        <h2 className="heading-2 mb-block">{title}</h2>
        <ol className="start-steps">
          {steps.map((step) => (
            <li key={step.title}>
              <h3 className="heading-3">{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
