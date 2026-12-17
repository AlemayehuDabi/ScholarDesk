import type { ReactNode } from "react";
import clsx from "clsx";
import { DataTable } from "@/components/ui/data-table";
import { TextLink } from "@/components/ui/links";
import { PageHead } from "@/components/ui/page-head";
import type { Dictionary } from "@/i18n/dictionary";
import type { PageContext } from "@/lib/page";
import { PENDING } from "@/lib/routes";

/** The main projects inside the app: name, what it does and its licence. */
function projectRows({ uses, noto, csl, mitOrApache, gplLater }: Dictionary["legal"]["built"]) {
  return [
    ["llama.cpp", uses.llama, "MIT"],
    ["Typst", uses.typst, "Apache 2.0"],
    ["PyMuPDF", uses.pymupdf, "AGPL 3.0"],
    ["sqlite-vec", uses.sqliteVec, mitOrApache],
    ["multilingual-e5-small", uses.e5, "MIT"],
    ["python-libzim", uses.libzim, gplLater],
    [noto, uses.noto, "SIL OFL 1.1"],
    [csl, uses.csl, "CC BY-SA 3.0"],
  ];
}

function Entry({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={clsx("ledger", className)}>
      <h2 className="heading-3">{title}</h2>
      {children}
    </section>
  );
}

export function LegalPage({ t }: PageContext) {
  const { title, lead, plain, yours, models, built } = t.legal;
  return (
    <>
      <PageHead title={title} lead={lead} className="pb-[clamp(44px,5vw,72px)]" />
      <div className="wrap pb-section">
        <Entry title={plain.title}>
          <div className="article">
            {plain.body.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            <p>
              <TextLink url={PENDING.license}>{plain.link}</TextLink>
            </p>
          </div>
        </Entry>
        {[yours, models].map((entry) => (
          <Entry key={entry.title} title={entry.title}>
            <div className="article">
              <p>{entry.body}</p>
            </div>
          </Entry>
        ))}
        <Entry title={built.title} className="border-b border-rule-strong">
          <div className="scroll-x">
            <DataTable
              className="min-w-[560px]"
              columns={built.columns}
              rows={projectRows(built)}
            />
          </div>
        </Entry>
      </div>
    </>
  );
}
