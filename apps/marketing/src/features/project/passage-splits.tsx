import { direction, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionary";

const WIDTH = 700;

/** Two rows of passages: one straddles the page break, the other stops at it. */
export function PassageSplits({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { alt, length, page, break: pageBreak } = t.pageNumbers.figure;
  const dir = direction(locale);
  const start = dir === "rtl" ? WIDTH : 0;
  return (
    <figure className="my-11">
      <svg
        viewBox={`0 0 ${WIDTH} 210`}
        role="img"
        aria-label={alt}
        direction={dir}
        className="w-full overflow-visible font-sans text-[15px] max-sm:text-[22px]"
      >
        <g className="fill-muted">
          <text x={start} y="16">
            {length}
          </text>
          <text x={start} y="122">
            {page}
          </text>
        </g>
        <g fill="#c9d5cc">
          <rect x="0" y="30" width="216" height="44" rx="3" />
          <rect x="484" y="30" width="216" height="44" rx="3" />
          <rect x="0" y="136" width="170" height="44" rx="3" />
          <rect x="178" y="136" width="168" height="44" rx="3" />
          <rect x="354" y="136" width="170" height="44" rx="3" />
          <rect x="532" y="136" width="168" height="44" rx="3" />
        </g>
        <rect x="224" y="30" width="252" height="44" rx="3" fill="#e9b8b0" />
        <path d="M350 22V188" className="stroke-brass" strokeWidth="2.25" strokeDasharray="5 5" />
        <text x="350" y="206" textAnchor="middle" className="fill-brass-ink">
          {pageBreak}
        </text>
      </svg>
    </figure>
  );
}
