import { FIGURE_INK, FigureSvg } from "./figure-svg";

export interface LeafLabels {
  alt: string;
  mesophyll: string;
  sheath: string;
  vein: string;
  stoma: string;
}

const POINTERS = [
  { key: "mesophyll", from: [468, 80], to: [538, 52] },
  { key: "sheath", from: [451, 131], to: [538, 117] },
  { key: "vein", from: [414, 141], to: [538, 171] },
  { key: "stoma", from: [293, 236], to: [538, 232] },
] as const;

export function LeafSection({ labels }: { labels: LeafLabels }) {
  return (
    <FigureSvg width={704} height={250} label={labels.alt}>
      <image href="/img/figures/leaf-section.svg" width={520} height={250} />
      {POINTERS.map(({ key, from, to }) => (
        <g key={key}>
          <path d={`M${from}L${to}`} stroke={FIGURE_INK} strokeWidth={0.9} fill="none" />
          <circle cx={from[0]} cy={from[1]} r={1.9} fill={FIGURE_INK} />
          <text x={to[0] + 5} y={to[1] + 4} className="fig-label">
            {labels[key]}
          </text>
        </g>
      ))}
    </FigureSvg>
  );
}
