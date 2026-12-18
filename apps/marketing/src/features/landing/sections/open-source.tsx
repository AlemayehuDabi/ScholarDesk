import { Github } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { ButtonLink } from "@/components/ui/links";
import type { PageContext } from "@/lib/page";
import { PENDING } from "@/lib/routes";

export function OpenSource({ locale, t }: PageContext) {
  const { title, lead, code, help } = t.landing.openSource;
  return (
    <section className="section">
      <div className="wrap split">
        <h2 className="heading-2">{title}</h2>
        <div className="stack">
          <p className="lead">{lead}</p>
          <div className="row">
            <ButtonLink tone="line" url={PENDING.repository}>
              <Icon as={Github} />
              {code}
            </ButtonLink>
            <ButtonLink tone="line" locale={locale} to="about">
              {help}
            </ButtonLink>
          </div>
        </div>
      </div>
    </section>
  );
}
