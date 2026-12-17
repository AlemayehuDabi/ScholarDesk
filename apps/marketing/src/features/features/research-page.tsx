import { BookOpen, Download, FlaskConical, Languages, Usb } from "lucide-react";
import { AppWindow } from "@/components/ui/app-window";
import { DataTable } from "@/components/ui/data-table";
import { Icon } from "@/components/ui/icon";
import { PageHead } from "@/components/ui/page-head";
import { Points } from "@/components/ui/points";
import { SectionHead } from "@/components/ui/section-head";
import { fill } from "@/i18n/fill";
import type { PageContext } from "@/lib/page";

/** Temperature, uptake in maize, uptake in wheat. The same made-up results as the lab report. */
const UPTAKE = [
  [20, 31.2, 24.8],
  [25, 34.6, 23.1],
  [30, 35.1, 19.4],
  [35, 33.9, 16.3],
] as const;

const PACK_ICONS = [BookOpen, FlaskConical, Languages, Usb];

const DATABASES = {
  openalex: "OpenAlex",
  semanticScholar: "Semantic Scholar",
  arxiv: "arXiv",
  crossref: "Crossref",
  pubmed: "PubMed",
} as const;

function Tables({ locale, t }: PageContext) {
  const { title, lead, columns, unit, found, save } = t.research.tables;
  const format = (options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(`${locale}-u-nu-latn`, { minimumFractionDigits: 1, ...options });
  const value = format();
  const difference = format({ signDisplay: "always", maximumFractionDigits: 1 });
  return (
    <section className="section">
      <div className="wrap split split-center">
        <div className="stack">
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
        </div>
        <div className="sheet sheet-pad scroll-x">
          <DataTable
            className="min-w-[460px]"
            columns={columns}
            rows={UPTAKE.map(([degrees, maize, wheat]) => [
              fill(unit, { value: String(degrees) }),
              value.format(maize),
              value.format(wheat),
              difference.format(maize - wheat),
            ])}
          />
          <div className="row mt-6 justify-between">
            <span className="small muted">{found}</span>
            <span className="btn btn-line btn-sm">
              <Icon as={Download} />
              {save}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

/** One line of a bibliography becoming an entry, with nothing filled in by guessing. */
function References({ t }: PageContext) {
  const { title, lead, fields, missing } = t.research.references;
  const original = (text: string) => (
    <span lang="en" dir="auto">
      {text}
    </span>
  );
  return (
    <section className="section section-leaf">
      <div className="wrap split split-center split-reverse">
        <div>
          <p className="serif text-xl leading-[1.55] text-muted" lang="en" dir="ltr">
            Sandoval M. (2004) The evolution of C4 photosynthesis: a synthesis. Plant Evolution
            Review.
          </p>
          <svg
            viewBox="0 0 20 64"
            width="20"
            height="64"
            className="my-2.5 ms-6.5"
            aria-hidden="true"
          >
            <path d="M10 2V56" className="stroke-brass" strokeWidth="2.25" />
            <circle cx="10" cy="58" r="5" className="fill-brass" />
          </svg>
          <div className="sheet sheet-pad py-3.5">
            <DataTable
              rows={[
                [fields.author, original("M. Sandoval")],
                [fields.year, "2004"],
                [fields.title, original("The evolution of C4 photosynthesis: a synthesis")],
                [fields.journal, original("Plant Evolution Review")],
                [
                  "DOI",
                  <i key="missing" className="muted">
                    {missing}
                  </i>,
                ],
              ]}
            />
          </div>
        </div>
        <div className="stack">
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
        </div>
      </div>
    </section>
  );
}

function Online({ t }: PageContext) {
  const { title, lead, databases, queue } = t.research.online;
  return (
    <section className="section cloth">
      <div className="wrap">
        <SectionHead title={title} lead={lead} />
        <ul className="people [--color-rule-strong:var(--color-cloth-rule)]">
          {Object.entries(DATABASES).map(([id, name]) => (
            <li key={id}>
              <h3>{name}</h3>
              <p className="muted">{databases[id as keyof typeof DATABASES]}</p>
            </li>
          ))}
        </ul>
        <p className="lead mt-11">{queue}</p>
      </div>
    </section>
  );
}

function Packs({ t }: PageContext) {
  const { title, lead, size, items } = t.research.packs;
  return (
    <section className="section">
      <div className="wrap split">
        <div className="stack">
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
          <p className="small muted">{size}</p>
        </div>
        <ul className="icon-list">
          {items.map((item, index) => (
            <li key={item.title}>
              <Icon as={PACK_ICONS[index] ?? BookOpen} />
              <span>
                <b>{item.title}</b>
                <small>{item.note}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function ResearchPage(context: PageContext) {
  const { title, lead, shotAlt, matrix } = context.t.research;
  return (
    <>
      <PageHead
        title={title}
        lead={lead}
        className="pb-[clamp(36px,4vw,60px)]"
        titleClassName="max-w-[12em]"
      />
      <section className="wrap">
        <AppWindow shot="matrix-detail" alt={shotAlt} eager />
        <div className="cols-3 mt-block">
          <Points items={matrix} heading="h2" />
        </div>
      </section>
      <Tables {...context} />
      <References {...context} />
      <Online {...context} />
      <Packs {...context} />
    </>
  );
}
