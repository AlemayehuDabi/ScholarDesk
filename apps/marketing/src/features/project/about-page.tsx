import { Github } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { ButtonLink } from "@/components/ui/links";
import { PageHead } from "@/components/ui/page-head";
import type { PageContext } from "@/lib/page";
import { PENDING } from "@/lib/routes";

export function AboutPage({ t }: PageContext) {
  const { title, story, promises, help } = t.about;
  return (
    <>
      <PageHead title={title} titleClassName="max-w-[13em]" />
      <section className="wrap pb-section">
        <div className="split">
          <div />
          <div className="article article-serif">
            {story.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </div>
      </section>
      <section className="section section-leaf">
        <div className="wrap">
          <h2 className="heading-2 mb-block">{promises.title}</h2>
          <div className="cols-2">
            {promises.items.map((item) => (
              <div key={item.title} className="ruled">
                <h3 className="heading-3">{item.title}</h3>
                <p>{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="section">
        <div className="wrap split">
          <div className="stack">
            <h2 className="heading-2">{help.title}</h2>
            <p className="lead">{help.lead}</p>
            <div className="row">
              <ButtonLink tone="green" url={PENDING.repository}>
                <Icon as={Github} />
                {help.button}
              </ButtonLink>
            </div>
          </div>
          <ul className="people">
            {help.items.map((item) => (
              <li key={item.title}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
