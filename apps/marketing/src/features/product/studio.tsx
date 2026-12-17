import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionary";
import { fill } from "@/i18n/fill";
import { THEMES } from "@/lib/themes";
import { ThemeStudio, type StudioTheme } from "./theme-studio";

export function Studio({ t, children }: { t: Dictionary; children: ReactNode }) {
  const labels = t.demos.studio;
  const [first, ...rest] = THEMES.map((id): StudioTheme => {
    const { name, best } = t.themes[id];
    return {
      id,
      name,
      best,
      alt: {
        behind: fill(labels.altBehind, { theme: name }),
        front: fill(labels.altFront, { theme: name }),
        slide: fill(labels.altSlide, { theme: name }),
      },
    };
  }) as [StudioTheme, ...StudioTheme[]];
  return (
    <ThemeStudio
      themes={[first, ...rest]}
      initial="editorial"
      label={labels.label}
      bestFor={labels.bestFor}
    >
      {children}
    </ThemeStudio>
  );
}
