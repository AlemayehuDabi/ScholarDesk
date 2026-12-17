import Link from "next/link";
import { AppWindow } from "@/components/ui/app-window";
import { PageHead } from "@/components/ui/page-head";
import type { PageContext } from "@/lib/page";
import { href } from "@/lib/routes";

const CHAPTERS = ["create", "refine", "study", "research", "classroom"] as const;

export function OverviewPage({ locale, t }: PageContext) {
  const { title, lead, index, shotAlt, listTitle, list } = t.features;
  return (
    <>
      <PageHead title={title} lead={lead} className="pb-7.5" />
      <nav className="wrap feature-index" aria-label={t.nav.features}>
        {CHAPTERS.map((chapter) => (
          <Link key={chapter} href={href(locale, chapter)}>
            <span>{t.nav[chapter]}</span>
            <span className="leader" />
            <span>{index[chapter]}</span>
          </Link>
        ))}
      </nav>
      <section className="section">
        <div className="wrap">
          <AppWindow shot="study" alt={shotAlt} />
        </div>
      </section>
      <section className="section pt-0">
        <div className="wrap">
          <h2 className="heading-2 mb-block">{listTitle}</h2>
          <div className="capabilities">
            {list.map((group) => (
              <section key={group.title}>
                <h3>{group.title}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
