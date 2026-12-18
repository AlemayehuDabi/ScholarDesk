import type { ReactNode } from "react";
import clsx from "clsx";
import { Copy, Download, Terminal } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { AppleLogo, Icon, WindowsLogo } from "@/components/ui/icon";
import { ButtonLink, TextLink } from "@/components/ui/links";
import { PageHead } from "@/components/ui/page-head";
import { SectionHead } from "@/components/ui/section-head";
import { Ram } from "@/features/product/ram";
import { rich } from "@/i18n/rich";
import type { PageContext } from "@/lib/page";
import { PENDING } from "@/lib/routes";
import { MacDialog, WindowsDialog } from "./dialog-mocks";

function Platforms({ t }: PageContext) {
  const { windows, mac, linux } = t.download;
  const platforms = [
    { name: "Windows", icon: WindowsLogo, url: PENDING.installerWindows, ...windows },
    { name: "macOS", icon: AppleLogo, url: PENDING.installerMac, ...mac },
    { name: "Linux", icon: Terminal, url: PENDING.installerLinuxAppImage, ...linux },
  ];
  const deb = (text: ReactNode) => <TextLink url={PENDING.installerLinuxDeb}>{text}</TextLink>;
  return (
    <div className="wrap pb-[clamp(56px,6vw,96px)]">
      <div className="platforms border-t border-cloth-rule">
        {platforms.map(({ name, icon, url, body, button, file }, index) => (
          <div key={name}>
            <Icon as={icon} />
            <h2>{name}</h2>
            <p>{body}</p>
            <ButtonLink tone={index === 0 ? "brass" : "line"} url={url}>
              <Icon as={Download} />
              {button}
            </ButtonLink>
            <span className={clsx("platform-alt", name !== "Linux" && "muted")}>
              {rich(file, { link: deb })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Warnings({ t }: PageContext) {
  const { title, lead, windows, mac, checksum } = t.download.warnings;
  return (
    <section className="section">
      <div className="wrap">
        <SectionHead title={title} lead={lead} />
        <div className="cols-2">
          <div>
            <WindowsDialog labels={windows} />
            <h3 className="heading-3 mt-7">{windows.heading}</h3>
            <p>{rich(windows.steps)}</p>
          </div>
          <div>
            <MacDialog labels={mac} />
            <h3 className="heading-3 mt-7">{mac.heading}</h3>
            <p>{rich(mac.steps)}</p>
          </div>
        </div>
        <div className="mt-[clamp(48px,5vw,76px)] max-w-[820px]">
          <h3 className="heading-3 mb-2">{checksum.title}</h3>
          <p className="muted mb-4.5">{checksum.body}</p>
          <div className="command-line" dir="ltr">
            <span>Get-FileHash .\ScholarDesk-setup.exe</span>
            <Icon as={Copy} />
          </div>
        </div>
      </div>
    </section>
  );
}

function Needs({ locale, t }: PageContext) {
  const { needs, offline } = t.download;
  return (
    <section className="section">
      <div className="wrap cols-2">
        <div>
          <h2 className="heading-2 mb-7">{needs.title}</h2>
          <DataTable rows={needs.rows} />
        </div>
        <div>
          <h2 className="heading-2 mb-7">{offline.title}</h2>
          <p className="lead">{offline.lead}</p>
          <p className="mt-5">
            <TextLink locale={locale} to="docs">
              {offline.link}
            </TextLink>
          </p>
        </div>
      </div>
    </section>
  );
}

export function DownloadPage(context: PageContext) {
  const { locale, t } = context;
  const { title, lead, model } = t.download;
  return (
    <>
      <section className="cloth">
        <PageHead
          title={title}
          lead={lead}
          size="display-1"
          className="pb-[clamp(30px,3.4vw,52px)]"
        />
        <Platforms {...context} />
      </section>
      <Warnings {...context} />
      <section className="section section-leaf">
        <div className="wrap">
          <Ram locale={locale} t={t} title={model.title} lead={model.lead} />
        </div>
      </section>
      <Needs {...context} />
    </>
  );
}
