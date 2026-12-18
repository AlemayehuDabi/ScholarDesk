import { FIGURE_INK, FigureSvg } from "./figure-svg";

const WIDTH = 520;
const HEIGHT = 190;
/** C4 lineages per ten million years, from 60 million years ago to 10. Illustrative. */
const COUNTS = [2, 3, 5, 9, 14, 12];

export function LineagePlot({ label }: { label: string }) {
  return (
    <FigureSvg width={WIDTH} height={HEIGHT} label={label}>
      <path d={`M30 ${HEIGHT - 34}H${WIDTH - 10}`} stroke={FIGURE_INK} strokeWidth={1} />
      {COUNTS.map((count, band) => {
        const x = 70 + band * 84;
        return (
          <g key={band}>
            {Array.from({ length: count }, (_, dot) => (
              <circle
                key={dot}
                cx={x + (dot % 2) * 13 - 6}
                cy={HEIGHT - 46 - Math.floor(dot / 2) * 15}
                r={5}
                fill={band > 2 ? "#1f5a40" : "#b9c9bf"}
              />
            ))}
            <text x={x} y={HEIGHT - 14} textAnchor="middle" className="fig-label">
              {60 - band * 10}
            </text>
          </g>
        );
      })}
    </FigureSvg>
  );
}
