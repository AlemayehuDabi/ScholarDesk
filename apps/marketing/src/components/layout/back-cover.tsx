import { Terminal } from "lucide-react";
import Image from "next/image";
import { AppleLogo, Icon, WindowsLogo } from "@/components/ui/icon";
import { ButtonLink } from "@/components/ui/links";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionary";

/** The closing call to action, blind-stamped like the back of the book. */
export function BackCover({ locale }: { locale: Locale }) {
  const t = getDictionary(locale).backCover;
  return (
    <section className="back-cover cloth">
      <Image
        className="emboss"
        src="/img/figures/emboss.svg"
        alt=""
        width={800}
        height={800}
        loading="lazy"
      />
      <div className="wrap">
        <h2 className="display-2">
          {t.title[0]}
          <br />
          {t.title[1]}
        </h2>
        <p className="lead">{t.lead}</p>
        <div className="row">
          <ButtonLink tone="brass" locale={locale} to="download">
            <Icon as={WindowsLogo} />
            {t.windows}
          </ButtonLink>
          <ButtonLink tone="line" locale={locale} to="download">
            <Icon as={AppleLogo} />
            macOS
          </ButtonLink>
          <ButtonLink tone="line" locale={locale} to="download">
            <Icon as={Terminal} />
            Linux
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
