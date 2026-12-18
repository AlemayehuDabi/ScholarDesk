import { Fragment } from "react";
import { TextLink } from "@/components/ui/links";
import type { PageContext } from "@/lib/page";
import { PassageSplits } from "./passage-splits";

export function PageNumbersPage({ locale, t }: PageContext) {
  const { back, title, time, intro, cut, refuse, measured } = t.pageNumbers;
  return (
    <article>
      <header className="wrap page-head pb-[clamp(36px,4vw,60px)]">
        <p>
          <TextLink locale={locale} to="blog">
            {back}
          </TextLink>
        </p>
        <h1 className="display-2 mt-6.5 max-w-[11em]">{title}</h1>
      </header>
      <div className="wrap split pb-section">
        <p className="small muted max-w-[22em] pt-2">{time}</p>
        <div className="article article-serif">
          {intro.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {[cut, refuse, measured].map((section) => (
            <Fragment key={section.title}>
              <h2>{section.title}</h2>
              {section.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {section === cut && <PassageSplits locale={locale} t={t} />}
            </Fragment>
          ))}
        </div>
      </div>
    </article>
  );
}
