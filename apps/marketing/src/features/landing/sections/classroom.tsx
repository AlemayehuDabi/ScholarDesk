import { TextLink } from "@/components/ui/links";
import { ClassCode, ClassList } from "@/features/product/class-board";
import { ChapterEyebrow } from "@/features/landing/chapters";
import type { PageContext } from "@/lib/page";

export function Classroom({ locale, t }: PageContext) {
  const { board, title, lead, note, link } = t.landing.classroom;
  return (
    <section className="section" id="classroom">
      <div className="wrap split split-center split-reverse">
        <div className="board cloth">
          <p className="muted">{board}</p>
          <ClassCode t={t} />
          <ClassList t={t} activity={["answering", "answering", "next", "reading", "reading"]} />
        </div>
        <div className="stack">
          <ChapterEyebrow anchor="classroom" t={t} />
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
          <p className="small muted">{note}</p>
          <TextLink locale={locale} to="classroom">
            {link}
          </TextLink>
        </div>
      </div>
    </section>
  );
}
