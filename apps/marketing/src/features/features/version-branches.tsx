import { direction, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionary";

const WIDTH = 1280;
const VERSIONS = [60, 245, 430, 690, 950, 1210];
const BRANCH = [600, 770];

/** A document's history as a line, with a branch that leaves it and is merged back. */
export function VersionBranches({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { alt, versions, branch } = t.refine.branches;
  const dir = direction(locale);
  const at = (x: number) => (dir === "rtl" ? WIDTH - x : x);
  const last = VERSIONS.length - 1;
  return (
    <div className="scroll-x">
      <svg
        viewBox={`0 0 ${WIDTH} 230`}
        role="img"
        aria-label={alt}
        direction={dir}
        className="w-full min-w-[860px] font-sans text-[17px]"
      >
        <g
          fill="none"
          strokeWidth="3"
          transform={dir === "rtl" ? `matrix(-1 0 0 1 ${WIDTH} 0)` : undefined}
        >
          <path d="M20 70H1260" className="stroke-cloth" />
          <path
            d="M430 70C500 70 490 168 570 168H800C880 168 880 70 950 70"
            className="stroke-brass"
          />
        </g>
        {VERSIONS.map((x, index) => (
          <g key={x}>
            <circle
              cx={at(x)}
              cy="70"
              r={index === last ? 11 : 9}
              className={index === last ? "fill-cloth" : "fill-paper stroke-cloth stroke-3"}
            />
            <text
              x={at(index === 0 ? 48 : index === last ? 1224 : x)}
              y="38"
              textAnchor={index === 0 ? "start" : index === last ? "end" : "middle"}
              className={index === last ? "fill-ink font-semibold" : "fill-ink-soft"}
            >
              {versions[index]}
            </text>
          </g>
        ))}
        {BRANCH.map((x) => (
          <circle key={x} cx={at(x)} cy="168" r="9" className="fill-brass" />
        ))}
        <text x={at(685)} y="206" textAnchor="middle" className="fill-brass-ink">
          {branch}
        </text>
      </svg>
    </div>
  );
}
