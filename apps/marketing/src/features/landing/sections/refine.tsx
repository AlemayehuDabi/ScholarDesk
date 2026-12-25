import { SectionHead } from "@/components/ui/section-head";
import { TextLink } from "@/components/ui/links";
import { Refine as RefineDemo } from "@/features/product/refine";
import { ChapterEyebrow } from "@/features/landing/chapters";
import type { PageContext } from "@/lib/page";

export function Refine({ locale, t }: PageContext) {
  const { title, lead, link } = t.landing.refine;
  return (
    <section className="section" id="refine">
      <div className="wrap">
        <SectionHead title={title} lead={lead} eyebrow={<ChapterEyebrow anchor="refine" t={t} />}>
          <TextLink locale={locale} to="refine">
            {link}
          </TextLink>
        </SectionHead>
        <RefineDemo t={t} sample="lab" />
      </div>
    </section>
  );
}
