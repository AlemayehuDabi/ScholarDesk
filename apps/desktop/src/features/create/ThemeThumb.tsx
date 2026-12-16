export interface ThemeInfo {
  id: string; name: string; description: string; bestFor: string; kinds: string[];
  colors: { bg: string; text: string; accent: string; heading: string; chart: string[] };
  slides: { bg: string; text: string; title: string; accent: string; titleBlock: boolean };
  fonts: { body: string; heading: string };
}

const lines = (n: number, color: string) =>
  Array.from({ length: n }, (_, i) => (
    <span key={i} className="block h-[3px] rounded-sm" style={{ background: color, width: i === n - 1 ? "62%" : i % 2 ? "92%" : "100%" }} />
  ));

/** A small drawn page or slide in the theme's own colours, so a theme can be judged before exporting. */
export function ThemeThumb({ theme, slides }: { theme: ThemeInfo; slides: boolean }) {
  const c = theme.colors, sl = theme.slides;
  if (!slides) {
    return (
      <span className="relative block aspect-[4/3] overflow-hidden rounded-lg border border-border/70 px-[14%] pt-[9%]" style={{ background: c.bg }} aria-hidden>
        <span className="block h-[7px] w-4/5 rounded-sm" style={{ background: c.heading }} />
        <span className="mt-[4px] block h-[3px] w-1/3 rounded-sm opacity-40" style={{ background: c.text }} />
        <span className="mt-[9px] block h-[5px] w-1/4 rounded-sm" style={{ background: c.accent }} />
        <span className="mt-[5px] block space-y-[3px] opacity-55">{lines(3, c.text)}</span>
        <span className="mt-[8px] block h-[5px] w-1/3 rounded-sm" style={{ background: c.accent }} />
        <span className="mt-[5px] block space-y-[3px] opacity-55">{lines(2, c.text)}</span>
        <span className="absolute bottom-2 end-2 flex items-end gap-[3px]">
          {c.chart.slice(0, 3).map((col, i) => <span key={i} className="block w-[5px] rounded-[1px]" style={{ background: col, height: 6 + ((i * 5) % 9) }} />)}
        </span>
      </span>
    );
  }
  return (
    <span className="relative block aspect-[4/3] overflow-hidden rounded-lg border border-border/70 p-2" style={{ background: sl.bg }} aria-hidden>
      {sl.titleBlock && <span className="absolute inset-x-0 top-0 block h-[42%]" style={{ background: sl.accent }} />}
      <span className="relative mt-1 block h-[7px] w-3/5 rounded-sm" style={{ background: sl.titleBlock ? sl.bg : sl.title }} />
      {!sl.titleBlock && <span className="relative mt-[5px] block h-[3px] w-6 rounded-sm" style={{ background: sl.accent }} />}
      <span className="relative mt-[12px] block space-y-[3px]" style={{ opacity: sl.titleBlock ? 0 : 0.55 }}>{lines(3, sl.text)}</span>
      <span className="absolute bottom-2 end-2 flex items-end gap-[3px]">
        {c.chart.slice(0, 3).map((col, i) => <span key={i} className="block w-[5px] rounded-[1px]" style={{ background: col, height: 6 + ((i * 5) % 9) }} />)}
      </span>
    </span>
  );
}
