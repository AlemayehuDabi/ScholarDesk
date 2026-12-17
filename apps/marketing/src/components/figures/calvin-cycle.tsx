import clsx from "clsx";
import { FigureSvg } from "./figure-svg";

export interface CalvinLabels {
  alt: string;
  name: string[];
  fixation: string[];
  reduction: string[];
  regeneration: string[];
}

const WIDTH = 520;
const HEIGHT = 236;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };
const RADIUS = 78;
const PHASES = ["#1f5a40", "#7fae8e", "#c3a05a"];

const round = (value: number) => Math.round(value * 10) / 10;
const onCircle = (angle: number, radius: number) =>
  [CENTER.x + radius * Math.cos(angle), CENTER.y + radius * Math.sin(angle)] as const;

/** One phase of the cycle: an arc with an arrowhead at its end. */
function phase(index: number) {
  const gap = 0.2;
  const third = (2 * Math.PI) / 3;
  const start = -Math.PI / 2 + index * third + gap;
  const end = -Math.PI / 2 + (index + 1) * third - gap - 0.06;
  const [x0, y0] = onCircle(start, RADIUS);
  const [x1, y1] = onCircle(end, RADIUS);
  const tip = [x1 - Math.sin(end) * 13, y1 + Math.cos(end) * 13];
  const points = [tip, onCircle(end, RADIUS + 10), onCircle(end, RADIUS - 10)];
  return {
    arc: `M${round(x0)} ${round(y0)}A${RADIUS} ${RADIUS} 0 0 1 ${round(x1)} ${round(y1)}`,
    head: points.map(([x = 0, y = 0]) => `${round(x)},${round(y)}`).join(" "),
  };
}

function Label({
  x,
  y,
  anchor,
  lines,
  strong = false,
}: {
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
  lines: readonly string[];
  strong?: boolean;
}) {
  return lines.map((line, index) => (
    <text
      key={line}
      x={x}
      y={y + index * 22}
      textAnchor={anchor}
      className={clsx("fig-label", (strong || index === 0) && "fig-label-strong")}
    >
      {line}
    </text>
  ));
}

export function CalvinCycle({ labels }: { labels: CalvinLabels }) {
  return (
    <FigureSvg width={WIDTH} height={HEIGHT} label={labels.alt}>
      {PHASES.map((color, index) => {
        const { arc, head } = phase(index);
        return (
          <g key={color}>
            <path d={arc} fill="none" stroke={color} strokeWidth={9} />
            <polygon points={head} fill={color} />
          </g>
        );
      })}
      <Label x={360} y={78} anchor="start" lines={labels.fixation} />
      <Label x={260} y={115} anchor="middle" lines={labels.name} />
      <Label x={356} y={176} anchor="start" lines={labels.reduction} />
      <Label x={156} y={80} anchor="end" lines={labels.regeneration} />
    </FigureSvg>
  );
}
