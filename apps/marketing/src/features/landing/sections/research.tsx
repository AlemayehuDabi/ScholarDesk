import { SectionHead } from "@/components/ui/section-head";
import { TextLink } from "@/components/ui/links";
import { LiteratureMatrix } from "@/features/product/literature-matrix";
import { ChapterEyebrow } from "@/features/landing/chapters";
import type { PageContext } from "@/lib/page";

export function Research({ locale, t }: PageContext) {
  const { title, lead, link } = t.landing.research;
  return (
    <section className="section section-leaf" id="research">
      <div className="wrap">
        <SectionHead title={title} lead={lead} eyebrow={<ChapterEyebrow anchor="research" t={t} />}>
          <TextLink locale={locale} to="research">
            {link}
          </TextLink>
        </SectionHead>
        <LiteratureMatrix t={t} />
      </div>
    </section>
  );
}
