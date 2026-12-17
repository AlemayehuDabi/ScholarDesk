import { Fragment } from "react";
import { Lightbulb } from "lucide-react";
import Link from "next/link";
import { AppWindow } from "@/components/ui/app-window";
import { DataTable } from "@/components/ui/data-table";
import { Icon } from "@/components/ui/icon";
import { ButtonLink, TextLink } from "@/components/ui/links";
import { rich } from "@/i18n/rich";
import type { PageContext } from "@/lib/page";
import { href, PENDING } from "@/lib/routes";

const SECTIONS = ["setup", "ask", "next", "keys"] as const;

function GuideMenu({ locale, t }: PageContext) {
  const { guides, menu } = t.firstSteps;
  return (
    <aside>
      <nav aria-label={guides}>
        {menu.map((group, groupIndex) => (
          <Fragment key={group.title}>
            <h4>{group.title}</h4>
            <ul>
              {group.items.map((item, index) => (
                <li key={item}>
                  {groupIndex === 0 && index === 0 ? (
                    <Link href={href(locale, "firstSteps")} aria-current="page">
                      {item}
                    </Link>
                  ) : (
                    <a href={PENDING.guide}>{item}</a>
                  )}
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
      </nav>
    </aside>
  );
}

function Steps({ steps }: { steps: readonly string[] }) {
  return (
    <ol className="nums">
      {steps.map((step) => (
        <li key={step}>{rich(step)}</li>
      ))}
    </ol>
  );
}

export function FirstStepsPage(context: PageContext) {
  const { t } = context;
  const { title, lead, onThisPage, setup, ask, next, keys, missing, suggest, nextGuide } =
    t.firstSteps;
  return (
    <div className="wrap docs-layout">
      <GuideMenu {...context} />
      <article className="article">
        <h1 className="display-2 mb-5.5 text-[clamp(2.5rem,4.6vw,4rem)]">{title}</h1>
        <p className="lead mb-11">{lead}</p>
        <h2 id="setup">{setup.title}</h2>
        <Steps steps={setup.steps} />
        <AppWindow shot="onboarding" alt={setup.shotAlt} className="my-8.5" />
        <h2 id="ask">{ask.title}</h2>
        <Steps steps={ask.steps} />
        <div className="note">
          <Icon as={Lightbulb} />
          <p>{ask.note}</p>
        </div>
        <h2 id="next">{next.title}</h2>
        <DataTable plain columns={next.columns} rows={next.rows} />
        <h2 id="keys">{keys.title}</h2>
        <p>{rich(keys.body)}</p>
        <footer className="row mt-16 justify-between border-t border-rule-strong pt-6.5">
          <span className="small muted">
            {missing} <TextLink url={PENDING.repository}>{suggest}</TextLink>
          </span>
          <ButtonLink tone="line" small url={PENDING.guide}>
            {nextGuide}
          </ButtonLink>
        </footer>
      </article>
      <aside>
        <nav aria-label={onThisPage}>
          <h4>{onThisPage}</h4>
          <ul>
            {SECTIONS.map((section) => (
              <li key={section}>
                <a href={`#${section}`}>{t.firstSteps[section].title}</a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
    </div>
  );
}
