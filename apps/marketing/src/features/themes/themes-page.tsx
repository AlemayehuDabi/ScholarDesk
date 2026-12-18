import Image from "next/image";
import { PageHead } from "@/components/ui/page-head";
import { fill } from "@/i18n/fill";
import type { PageContext } from "@/lib/page";
import { PAGE_SIZE, SLIDE_SIZE, THEME_COLORS, themeImage, THEMES } from "@/lib/themes";

const VIEWS = [
  { image: "page-behind", alt: "altBehind", size: PAGE_SIZE },
  { image: "page-front", alt: "altFront", size: PAGE_SIZE },
  { image: "slide-title", alt: "altTitle", size: SLIDE_SIZE },
  { image: "slide-chart", alt: "altSlide", size: SLIDE_SIZE },
] as const;

export function ThemesPage({ t }: PageContext) {
  const { title, lead, jump, colors } = t.themesPage;
  const labels = t.demos.studio;
  return (
    <>
      <PageHead
        title={title}
        lead={lead}
        className="pb-[clamp(30px,3vw,44px)]"
        titleClassName="max-w-[12em]"
      />
      <div className="wrap">
        <nav className="theme-jump" aria-label={jump}>
          {THEMES.map((id) => (
            <a key={id} href={`#${id}`}>
              {t.themes[id].name}
            </a>
          ))}
        </nav>
      </div>
      <div className="wrap pb-section">
        {THEMES.map((id) => {
          const theme = t.themes[id];
          return (
            <section key={id} className="theme-spread" id={id}>
              <div className="theme-info">
                <h2 className="heading-2">{theme.name}</h2>
                <p className="lead mt-4">{theme.about}</p>
                <p className="small muted mt-3.5">
                  {labels.bestFor} {theme.best}
                </p>
                <div className="swatches" role="img" aria-label={colors}>
                  {THEME_COLORS[id].map((color, index) => (
                    <i key={index} style={{ background: color }} />
                  ))}
                </div>
              </div>
              <div className="theme-views">
                {VIEWS.map(({ image, alt, size }) => (
                  <Image
                    key={image}
                    src={themeImage(id, image)}
                    alt={fill(labels[alt], { theme: theme.name })}
                    {...size}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
