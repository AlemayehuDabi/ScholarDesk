import { Fragment } from "react";
import { TriangleAlert } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { TextLink } from "@/components/ui/links";
import { PageHead } from "@/components/ui/page-head";
import { PrivacyLine } from "@/features/product/privacy-line";
import type { PageContext } from "@/lib/page";
import { PENDING } from "@/lib/routes";

/** The section about the vault, which ends with a warning. */
const VAULT = 2;

export function PrivacyPage({ t }: PageContext) {
  const { title, lead, inside, outside, outsideItems, detail, sections, passphrase, code } =
    t.privacy;
  return (
    <>
      <PageHead title={title} lead={lead} titleClassName="max-w-[12em]" />
      <section className="cloth py-[clamp(64px,7vw,110px)]">
        <div className="wrap">
          <PrivacyLine
            t={t}
            heading="h2"
            inside={inside}
            outside={outside}
            outsideItems={outsideItems}
            className="mt-0"
          />
        </div>
      </section>
      <section className="section">
        <div className="wrap split">
          <h2 className="heading-2">{detail}</h2>
          <div className="article">
            {sections.map((section, index) => (
              <Fragment key={section.title}>
                <h3>{section.title}</h3>
                <p>{section.body}</p>
                {index === VAULT && (
                  <div className="note">
                    <Icon as={TriangleAlert} />
                    <p>{passphrase}</p>
                  </div>
                )}
              </Fragment>
            ))}
            <p>
              <TextLink url={PENDING.repository}>{code}</TextLink>
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
