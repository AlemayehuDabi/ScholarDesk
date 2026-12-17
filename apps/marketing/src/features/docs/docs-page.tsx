import { Search } from "lucide-react";
import { Faq } from "@/components/ui/faq";
import { Icon } from "@/components/ui/icon";
import { TextLink } from "@/components/ui/links";
import { PageHead } from "@/components/ui/page-head";
import type { PageContext } from "@/lib/page";
import { PENDING } from "@/lib/routes";

export function DocsPage({ locale, t }: PageContext) {
  const { title, search, groups, help } = t.docs;
  return (
    <>
      <PageHead title={title} className="pb-[clamp(44px,5vw,72px)]">
        <label className="docs-search mt-8.5">
          <Icon as={Search} />
          <span className="sr-only">{search}</span>
          <input type="search" name="q" placeholder={search} autoComplete="off" />
          <kbd>/</kbd>
        </label>
      </PageHead>
      <div className="wrap pb-section">
        {groups.map((group, groupIndex) => (
          <section key={group.title} className="ledger">
            <h2 className="heading-3">{group.title}</h2>
            <ul className="cols-2 gap-x-12 gap-y-7.5">
              {group.guides.map((guide, index) => {
                const written = groupIndex === 0 && index === 0;
                const target = written
                  ? ({ locale, to: "firstSteps" } as const)
                  : { url: PENDING.guide };
                return (
                  <li key={guide.title}>
                    <TextLink {...target} className="heading-3 decoration-1">
                      {guide.title}
                    </TextLink>
                    <p className="mt-2">{guide.body}</p>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <section className="ledger border-b border-rule-strong">
          <h2 className="heading-3">{help.title}</h2>
          <Faq items={help.items} />
        </section>
      </div>
    </>
  );
}
