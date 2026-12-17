import { AppWindow } from "@/components/ui/app-window";
import { SectionHead } from "@/components/ui/section-head";
import { rich } from "@/i18n/rich";
import type { PageContext } from "@/lib/page";

export function Languages({ t }: PageContext) {
  const { title, lead, shots, comforts } = t.landing.languages;
  return (
    <section className="section section-mist overflow-hidden" id="languages">
      <div className="wrap">
        <SectionHead title={title} lead={lead} />
        <div className="screens">
          <AppWindow shot="home-fr" alt={shots.fr} />
          <AppWindow shot="home" alt={shots.en} />
          <AppWindow shot="home-ar" alt={shots.ar} />
        </div>
        <div className="comforts">
          {comforts.map((comfort) => (
            <div key={comfort.title}>
              <b>{comfort.title}</b>
              <p>{rich(comfort.body)}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
