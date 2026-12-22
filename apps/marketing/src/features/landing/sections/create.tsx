import { SectionHead } from "@/components/ui/section-head";
import { TextLink } from "@/components/ui/links";
import { Studio } from "@/features/product/studio";
import { ChapterEyebrow } from "@/features/landing/chapters";
import type { PageContext } from "@/lib/page";

export function Create({ locale, t }: PageContext) {
  const { title, lead, link, formats } = t.landing.create;
  return (
    <section className="section section-leaf" id="create">
      <div className="wrap">
        <SectionHead title={title} lead={lead} eyebrow={<ChapterEyebrow anchor="create" t={t} />}>
          <TextLink locale={locale} to="create">
            {link}
          </TextLink>
        </SectionHead>
        <Studio t={t}>
          <ul className="formats">
            {formats.map((format) => (
              <li key={format.name}>
                {format.name}
                <span>{format.note}</span>
              </li>
            ))}
          </ul>
        </Studio>
      </div>
    </section>
  );
}
