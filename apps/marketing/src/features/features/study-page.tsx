import { AppWindow } from "@/components/ui/app-window";
import { PageHead } from "@/components/ui/page-head";
import { Points } from "@/components/ui/points";
import { SectionHead } from "@/components/ui/section-head";
import { ExamQuestion } from "@/features/product/exam-question";
import { Flashcard } from "@/features/product/flashcard";
import { TutorTalk } from "@/features/product/tutor-talk";
import { rich } from "@/i18n/rich";
import type { PageContext } from "@/lib/page";

/** Reviews per day as a share of the busiest one. The last day is still going. */
const REVIEWS = ["h-full", "h-[86%]", "h-[95%]", "h-[58%]", "h-[58%]", "h-[77%]", "h-[18%]"];

function Cards({ t }: PageContext) {
  const { title, lead, week, chartAlt, days, streak } = t.study.cards;
  return (
    <section className="section section-mist">
      <div className="wrap">
        <SectionHead title={title} lead={lead} />
        <div className="desk">
          <Flashcard card={t.demos.flashcard.cards.photosynthesis} labels={t.demos.flashcard} />
          <div>
            <h3 className="heading-3 mb-8.5">{week}</h3>
            <div className="review-bars mb-13" role="img" aria-label={chartAlt}>
              {REVIEWS.map((height, index) => (
                <div
                  key={days[index]}
                  className={index === REVIEWS.length - 1 ? `is-today ${height}` : height}
                >
                  <span>{days[index]}</span>
                </div>
              ))}
            </div>
            <p className="lead">{streak}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function StudyPage(context: PageContext) {
  const { t } = context;
  const { title, lead, shotAlt, basics, exam, tutor } = t.study;
  return (
    <>
      <section className="cloth cloth-over">
        <PageHead title={title} lead={lead} size="display-1" titleClassName="max-w-[8.5em]" />
        <div className="wrap">
          <AppWindow shot="reader" alt={shotAlt} eager />
        </div>
      </section>
      <section className="section pt-[clamp(56px,6vw,92px)]">
        <div className="wrap cols-3">
          <Points items={basics} heading="h2" />
        </div>
      </section>
      <Cards {...context} />
      <section className="section">
        <div className="wrap split split-center">
          <div className="stack">
            <h2 className="heading-2">{exam.title}</h2>
            <p className="lead">{exam.lead}</p>
          </div>
          <ExamQuestion labels={t.demos.exam} why={rich(t.demos.exam.why)} />
        </div>
      </section>
      <section className="section section-leaf">
        <div className="wrap split">
          <div className="stack">
            <h2 className="heading-2">{tutor.title}</h2>
            <p className="lead">{tutor.lead}</p>
          </div>
          <TutorTalk t={t} full onLeaf />
        </div>
      </section>
    </>
  );
}
