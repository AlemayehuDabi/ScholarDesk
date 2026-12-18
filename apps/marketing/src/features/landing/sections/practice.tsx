import { SectionHead } from "@/components/ui/section-head";
import { TextLink } from "@/components/ui/links";
import { ExamQuestion } from "@/features/product/exam-question";
import { Flashcard } from "@/features/product/flashcard";
import { TutorTalk } from "@/features/product/tutor-talk";
import type { PageContext } from "@/lib/page";

export function Practice({ locale, t }: PageContext) {
  const { title, lead, link, tutorTitle, tutorLead } = t.landing.practice;
  return (
    <section className="section" id="practice">
      <div className="wrap">
        <SectionHead title={title} lead={lead}>
          <TextLink locale={locale} to="study">
            {link}
          </TextLink>
        </SectionHead>
        <div className="desk">
          <Flashcard card={t.demos.flashcard.cards.calvin} labels={t.demos.flashcard} />
          <ExamQuestion labels={t.demos.exam} />
          <div className="split split-center col-span-full">
            <div>
              <h3 className="heading-3 mb-2.5 text-[2rem]">{tutorTitle}</h3>
              <p className="lead">{tutorLead}</p>
            </div>
            <TutorTalk t={t} />
          </div>
        </div>
      </div>
    </section>
  );
}
