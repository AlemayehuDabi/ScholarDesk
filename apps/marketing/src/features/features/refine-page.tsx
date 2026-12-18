import { Check, X } from "lucide-react";
import { AppWindow } from "@/components/ui/app-window";
import { Icon } from "@/components/ui/icon";
import { PageHead } from "@/components/ui/page-head";
import { SectionHead } from "@/components/ui/section-head";
import { Refine } from "@/features/product/refine";
import { rich } from "@/i18n/rich";
import type { PageContext } from "@/lib/page";
import { VersionBranches } from "./version-branches";

/** Where each example slider sits: tone, length, reading level. */
const SLIDER_WIDTHS = ["w-[74%]", "w-[36%]", "w-[50%]"];

function Controls({ t }: PageContext) {
  const { title, lead, label, items } = t.refine.controls;
  return (
    <section className="section">
      <div className="wrap split split-center">
        <div className="stack">
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
        </div>
        <ul className="sliders" aria-label={label}>
          {items.map((item, index) => (
            <li key={item.name}>
              <p>
                {item.name}
                <span>{item.value}</span>
              </p>
              <div className="slider-bar">
                <i className={SLIDER_WIDTHS[index]} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Proofread({ t }: PageContext) {
  const { title, lead, items } = t.refine.proofread;
  return (
    <section className="section section-leaf">
      <div className="wrap split split-center split-reverse">
        <div className="sheet sheet-pad">
          <ul className="proofread">
            {items.map((item) => (
              <li key={item.text}>
                <span>
                  {rich(item.text)}
                  <small>{item.reason}</small>
                </span>
                <span className="row flex-nowrap gap-1.5">
                  <span className="reject">
                    <Icon as={X} />
                  </span>
                  <span className="accept">
                    <Icon as={Check} />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="stack">
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
        </div>
      </div>
    </section>
  );
}

export function RefinePage(context: PageContext) {
  const { title, lead, branches, shotAlt } = context.t.refine;
  return (
    <>
      <PageHead
        title={title}
        lead={lead}
        className="pb-[clamp(36px,4vw,60px)]"
        titleClassName="max-w-[11em]"
      />
      <section className="wrap">
        <Refine t={context.t} sample="discussion" />
      </section>
      <Controls {...context} />
      <Proofread {...context} />
      <section className="section">
        <div className="wrap">
          <SectionHead title={branches.title} lead={branches.lead} />
          <VersionBranches {...context} />
        </div>
      </section>
      <section className="wrap pb-section">
        <AppWindow shot="refine" alt={shotAlt} />
      </section>
    </>
  );
}
