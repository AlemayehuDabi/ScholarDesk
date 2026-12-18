"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { rovingTarget } from "@/lib/roving";
import { PAGE_SIZE, SLIDE_SIZE, themeImage, type ThemeId } from "@/lib/themes";

export interface StudioTheme {
  id: ThemeId;
  name: string;
  best: string;
  alt: { behind: string; front: string; slide: string };
}

/** Real exports of one report and one slide deck, in whichever theme is selected. */
export function ThemeStudio({
  themes,
  initial,
  label,
  bestFor,
  children,
}: {
  themes: readonly [StudioTheme, ...StudioTheme[]];
  initial: ThemeId;
  label: string;
  bestFor: string;
  children: ReactNode;
}) {
  const [selected, setSelected] = useState<ThemeId>(initial);
  const panel = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const theme = themes.find((item) => item.id === selected) ?? themes[0];

  const select = (next: StudioTheme) => {
    setSelected(next.id);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    panel.current?.querySelectorAll("img").forEach((image) => {
      image.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 400, easing: "ease-out" });
    });
  };

  return (
    <div className="studio" ref={panel}>
      <div className="ribbon-tabs" role="tablist" aria-label={label}>
        {themes.map((item, index) => (
          <button
            key={item.id}
            ref={(element) => {
              tabs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${id}-${item.id}`}
            aria-selected={item.id === theme.id}
            aria-controls={`${id}-panel`}
            tabIndex={item.id === theme.id ? 0 : -1}
            onClick={() => select(item)}
            onKeyDown={(event) => {
              const target = rovingTarget(event, index, themes.length);
              const next = target === null ? undefined : themes[target];
              if (target === null || !next) return;
              event.preventDefault();
              tabs.current[target]?.focus();
              select(next);
            }}
          >
            {item.name}
          </button>
        ))}
      </div>
      <div
        className="studio-pages"
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${theme.id}`}
      >
        <Image
          className="page-behind"
          src={themeImage(theme.id, "page-behind")}
          alt={theme.alt.behind}
          {...PAGE_SIZE}
        />
        <Image
          className="page-front"
          src={themeImage(theme.id, "page-front")}
          alt={theme.alt.front}
          {...PAGE_SIZE}
        />
      </div>
      <div className="studio-aside">
        <Image src={themeImage(theme.id, "slide-chart")} alt={theme.alt.slide} {...SLIDE_SIZE} />
        <p className="small muted mt-4" aria-live="polite">
          {bestFor} <span className="text-ink">{theme.best}</span>
        </p>
        {children}
      </div>
    </div>
  );
}
