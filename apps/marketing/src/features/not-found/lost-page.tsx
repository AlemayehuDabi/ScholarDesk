import { ButtonLink } from "@/components/ui/links";
import type { PageContext } from "@/lib/page";

const LINES = ["", "", "bg-[#f3dfae] w-[64%]", "mt-6.5", "", "w-[82%]"];

export function LostPage({ locale, t }: PageContext) {
  const { title, lead, home, docs, missing } = t.notFound;
  return (
    <main id="main">
      <section className="wrap lost">
        <div>
          <h1 className="display-2">{title}</h1>
          <p className="lead mt-6 mb-8.5">{lead}</p>
          <div className="row">
            <ButtonLink tone="green" locale={locale} to="home">
              {home}
            </ButtonLink>
            <ButtonLink tone="line" locale={locale} to="docs">
              {docs}
            </ButtonLink>
          </div>
        </div>
        <div className="book-page" aria-hidden="true">
          <header>
            <span>ScholarDesk</span>
            <span>{missing}</span>
          </header>
          <div className="mt-10 grid gap-3.75">
            {LINES.map((line, index) => (
              <i key={index} className={`block h-2.25 bg-[#ebe9e0] ${line}`} />
            ))}
          </div>
          <footer className="text-base">404</footer>
        </div>
      </section>
    </main>
  );
}
