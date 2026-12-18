import type { PageContext } from "@/lib/page";

export function People({ t }: PageContext) {
  const { title, items } = t.landing.people;
  return (
    <section className="section pt-0">
      <div className="wrap">
        <h2 className="sr-only">{title}</h2>
        <ul className="people">
          {items.map((item) => (
            <li key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
