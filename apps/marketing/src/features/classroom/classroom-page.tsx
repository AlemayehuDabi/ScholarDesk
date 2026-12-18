import { ShieldCheck } from "lucide-react";
import { AppWindow } from "@/components/ui/app-window";
import { DataTable } from "@/components/ui/data-table";
import { Icon } from "@/components/ui/icon";
import { TextLink } from "@/components/ui/links";
import { PageHead } from "@/components/ui/page-head";
import { SectionHead } from "@/components/ui/section-head";
import { ClassCode, ClassList } from "@/features/product/class-board";
import type { PageContext } from "@/lib/page";

const ROOM = ["answering", "answering", "next", "second", "reading", "reading"] as const;

function Board({ t }: PageContext) {
  const { name, join } = t.classroom.board;
  return (
    <div className="board bg-cloth-deep shadow-[0_0_0_1px_var(--color-cloth-rule),var(--shadow-lift)]">
      <div className="split split-center gap-[clamp(28px,5vw,80px)]">
        <div className="[&_.class-code]:m-0 [&_.class-code_span]:bg-cloth">
          <p className="muted">{name}</p>
          <p className="serif mt-2 mb-5.5 text-[clamp(1.6rem,2.6vw,2.25rem)] leading-[1.2]">
            {join}
          </p>
          <ClassCode t={t} />
        </div>
        <ClassList t={t} activity={ROOM} />
      </div>
    </div>
  );
}

function Steps({ t }: PageContext) {
  return (
    <section className="section pt-[clamp(64px,7vw,110px)]">
      <div className="wrap cols-2">
        {[t.classroom.teacher, t.classroom.student].map(({ title, steps }) => (
          <div key={title}>
            <h2 className="heading-2 mb-9">{title}</h2>
            <ol className="steps">
              {steps.map((step) => (
                <li key={step.title}>
                  <div>
                    <b>{step.title}</b>
                    <p>{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

function WhatTravels({ t }: PageContext) {
  const { title, lead, columns, rows, note } = t.classroom.travels;
  return (
    <section className="section section-leaf">
      <div className="wrap">
        <SectionHead title={title} lead={lead} />
        <div className="scroll-x">
          <DataTable className="min-w-[640px]" columns={columns} rows={rows} hideFirstColumn />
        </div>
        <div className="note mt-9 max-w-[760px]">
          <Icon as={ShieldCheck} />
          <p>{note}</p>
        </div>
      </div>
    </section>
  );
}

export function ClassroomPage(context: PageContext) {
  const { locale, t } = context;
  const { title, lead, setup } = t.classroom;
  return (
    <>
      <section className="cloth cloth-over">
        <PageHead
          title={title}
          lead={lead}
          size="display-1"
          className="pb-[clamp(40px,4.6vw,68px)]"
          titleClassName="max-w-[8.4em]"
        />
        <div className="wrap">
          <Board {...context} />
        </div>
      </section>
      <Steps {...context} />
      <WhatTravels {...context} />
      <section className="section">
        <div className="wrap split split-center split-narrow">
          <div className="stack">
            <h2 className="heading-2">{setup.title}</h2>
            <p className="lead">{setup.lead}</p>
            <TextLink locale={locale} to="docs">
              {setup.link}
            </TextLink>
          </div>
          <AppWindow shot="classroom" alt={setup.shotAlt} />
        </div>
      </section>
    </>
  );
}
