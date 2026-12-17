import { Download } from "lucide-react";
import { AppWindow } from "@/components/ui/app-window";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icon";
import { ButtonLink, TextLink } from "@/components/ui/links";
import { Points } from "@/components/ui/points";
import { SectionHead } from "@/components/ui/section-head";
import { Studio } from "@/features/product/studio";
import type { PageContext } from "@/lib/page";
import { CitationStyles } from "./citation-styles";

function Intro({ locale, t }: PageContext) {
  const { title, lead, download } = t.create;
  return (
    <header className="wrap page-head">
      <div className="section-head m-0 items-start">
        <h1 className="display-2">{title}</h1>
        <div>
          <p className="lead mt-2">{lead}</p>
          <div className="row">
            <ButtonLink tone="green" locale={locale} to="download">
              <Icon as={Download} />
              {download}
            </ButtonLink>
          </div>
        </div>
      </div>
    </header>
  );
}

/** The request on one sheet and the proposed outline on the next. */
function FromSentence({ t }: PageContext) {
  const { prompt, outline } = t.create;
  return (
    <section className="wrap pb-section">
      <div className="cols-2 items-start gap-x-[clamp(28px,3vw,44px)] gap-y-7">
        <div className="sheet sheet-pad">
          <p className="muted small mb-3">{prompt.label}</p>
          <p className="serif text-[clamp(1.5rem,2.6vw,2.25rem)] leading-[1.3] tracking-[-0.012em]">
            {prompt.text}
          </p>
          <div className="row mt-8.5">
            {prompt.sources.map((source) => (
              <Chip key={source} className="h-[2.2em] px-[0.8em] text-sm">
                {source}
              </Chip>
            ))}
          </div>
        </div>
        <div className="sheet sheet-pad mt-[clamp(0px,5vw,72px)]">
          <p className="muted small mb-3">{outline.label}</p>
          <ol className="doc-outline">
            {outline.items.map((item) => (
              <li key={item.title}>
                {item.title}
                <small>{item.note}</small>
              </li>
            ))}
          </ol>
          <div className="row mt-6.5">
            <span className="btn btn-line btn-sm">{outline.edit}</span>
            <span className="btn btn-green btn-sm">{outline.write}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function InEveryTheme({ locale, t }: PageContext) {
  const { title, lead, link } = t.create.studio;
  return (
    <section className="section section-leaf">
      <div className="wrap">
        <SectionHead title={title} lead={lead} />
        <Studio t={t}>
          <p className="mt-7">
            <TextLink locale={locale} to="themes">
              {link}
            </TextLink>
          </p>
        </Studio>
      </div>
    </section>
  );
}

function Templates({ t }: PageContext) {
  const { title, lead, items } = t.create.templates;
  return (
    <section className="section">
      <div className="wrap">
        <SectionHead title={title} lead={lead} />
        <ul className="template-grid">
          {items.map((item) => (
            <li key={item.name}>
              {item.name}
              <small>{item.note}</small>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Citations({ t }: PageContext) {
  const { title, lead, label } = t.create.citations;
  return (
    <section className="section section-mist">
      <div className="wrap split">
        <div className="stack">
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
        </div>
        <CitationStyles label={label} />
      </div>
    </section>
  );
}

function Slides({ t }: PageContext) {
  const { shotAlt, items } = t.create.slides;
  return (
    <section className="section">
      <div className="wrap">
        <AppWindow shot="slides" alt={shotAlt} />
        <div className="cols-3 mt-block">
          <Points items={items} heading="h3" />
        </div>
      </div>
    </section>
  );
}

export function CreatePage(context: PageContext) {
  return (
    <>
      <Intro {...context} />
      <FromSentence {...context} />
      <InEveryTheme {...context} />
      <Templates {...context} />
      <Citations {...context} />
      <Slides {...context} />
    </>
  );
}
