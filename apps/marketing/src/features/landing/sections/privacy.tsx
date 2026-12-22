import { Eyebrow } from "@/components/ui/eyebrow";
import { TextLink } from "@/components/ui/links";
import { PrivacyLine } from "@/features/product/privacy-line";
import type { PageContext } from "@/lib/page";

export function Privacy({ locale, t }: PageContext) {
  const { title, inside, outside, outsideItems, switch: switchLabel, link } = t.landing.privacy;
  return (
    <section className="section cloth" id="privacy">
      <div className="wrap">
        <Eyebrow>{t.nav.privacy}</Eyebrow>
        <h2 className="display-2 max-w-[13em]">{title}</h2>
        <PrivacyLine
          t={t}
          heading="h3"
          inside={inside}
          outside={outside}
          outsideItems={outsideItems}
          switchLabel={switchLabel}
        />
        <p className="mt-14">
          <TextLink locale={locale} to="privacy">
            {link}
          </TextLink>
        </p>
      </div>
    </section>
  );
}
