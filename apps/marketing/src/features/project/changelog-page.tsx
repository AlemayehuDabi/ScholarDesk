import { Fragment } from "react";
import { PageHead } from "@/components/ui/page-head";
import type { PageContext } from "@/lib/page";

export function ChangelogPage({ t }: PageContext) {
  const { title, lead, releases } = t.changelog;
  return (
    <>
      <PageHead title={title} lead={lead} className="pb-[clamp(44px,5vw,72px)]" />
      <div className="wrap pb-section">
        {releases.map((release) => (
          <section key={release.version} className="ledger">
            <div>
              <h2 className="heading-2">{release.version}</h2>
              <p className="muted mt-2">{release.date}</p>
            </div>
            <div className="article">
              <p className="serif mb-9 text-2xl leading-[1.45] text-ink">{release.summary}</p>
              {release.groups.map((group) => (
                <Fragment key={group.title}>
                  <h3>{group.title}</h3>
                  <ul className="dots">
                    {group.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </Fragment>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
