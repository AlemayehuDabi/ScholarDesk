import type { ReactNode } from "react";
import { CalvinCycle } from "@/components/figures/calvin-cycle";
import { LeafSection } from "@/components/figures/leaf-section";
import { LineagePlot } from "@/components/figures/lineage-plot";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Icon, WindowsLogo } from "@/components/ui/icon";
import { ButtonLink, TextLink } from "@/components/ui/links";
import type { Dictionary } from "@/i18n/dictionary";
import { rich } from "@/i18n/rich";
import type { PageContext } from "@/lib/page";
import { HeroStage } from "./hero-stage";

type TextbookPage = Dictionary["landing"]["hero"]["demo"]["pages"][number];

function PageContent({ page, figure }: { page: TextbookPage; figure: ReactNode }) {
  return (
    <>
      <header>
        {page.running.map((text) => (
          <span key={text}>{text}</span>
        ))}
      </header>
      <h4>{page.heading}</h4>
      <p>{rich(page.before)}</p>
      <figure>
        {figure}
        <figcaption>{page.caption}</figcaption>
      </figure>
      <p>{rich(page.after)}</p>
      <footer>{page.number}</footer>
    </>
  );
}

export function Hero({ locale, t }: PageContext) {
  const hero = t.landing.hero;
  const { pages, figures, ...labels } = hero.demo;
  const drawings = [
    <CalvinCycle key="calvin" labels={figures.calvin} />,
    <LeafSection key="leaf" labels={figures.leaf} />,
    <LineagePlot key="lineages" label={figures.lineages} />,
  ];
  return (
    <section className="hero cloth">
      <div className="wrap">
        <div className="hero-top">
          <div>
            <Eyebrow foil>{hero.eyebrow}</Eyebrow>
            <h1 className="display-1">
              {hero.title.map((line) => (
                <span key={line}>{line} </span>
              ))}
            </h1>
          </div>
          <div className="hero-side">
            <p className="lead">{hero.lead}</p>
            <div className="row">
              <ButtonLink tone="brass" locale={locale} to="download">
                <Icon as={WindowsLogo} />
                {hero.download}
              </ButtonLink>
              <ButtonLink tone="line" locale={locale} to="features">
                {hero.see}
              </ButtonLink>
            </div>
            <p className="hero-note">
              {rich(hero.note, {
                link: (text) => (
                  <TextLink locale={locale} to="download">
                    {text}
                  </TextLink>
                ),
              })}
            </p>
          </div>
        </div>
        <HeroStage
          labels={labels}
          sources={pages.map((page, index) => ({
            source: page.source,
            page: page.page,
            content: <PageContent page={page} figure={drawings[index]} />,
          }))}
        />
      </div>
    </section>
  );
}
