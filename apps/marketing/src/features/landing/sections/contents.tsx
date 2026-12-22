import { Eyebrow } from "@/components/ui/eyebrow";
import { TextLink } from "@/components/ui/links";
import { CHAPTERS } from "@/features/landing/chapters";
import type { PageContext } from "@/lib/page";

/** A table of contents for the page: each chapter, what it covers, and a jump to it. */
export function Contents({ locale, t }: PageContext) {
  const { label, title, link } = t.landing.contents;
  return (
    <section className="section contents-section" aria-labelledby="contents-title">
      <div className="wrap">
        <div className="contents-head">
          <div>
            <Eyebrow>{label}</Eyebrow>
            <h2 id="contents-title" className="heading-2">
              {title}
            </h2>
          </div>
          <TextLink locale={locale} to="features" className="contents-all">
            {link}
            <span className="arrow" aria-hidden="true">
              →
            </span>
          </TextLink>
        </div>
        <ol className="contents">
          {CHAPTERS.map((chapter) => (
            <li key={chapter.anchor}>
              <a href={`#${chapter.anchor}`}>
                <span className="num">{chapter.number}</span>
                <span className="name">{t.nav[chapter.topic]}</span>
                <span className="desc">{t.meta[chapter.topic].description}</span>
                <span className="arrow" aria-hidden="true">
                  →
                </span>
              </a>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
