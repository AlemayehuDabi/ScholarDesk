import type { Dictionary } from "@/i18n/dictionary";

const CODE = [..."K7M2QX"];

export function ClassCode({ t }: { t: Dictionary }) {
  return (
    <div className="class-code" role="img" aria-label={t.demos.board.codeLabel} dir="ltr">
      {CODE.map((character) => (
        <span key={character}>{character}</span>
      ))}
    </div>
  );
}

type Activity = "answering" | "next" | "second" | "reading";

/** Who is connected and who is being answered. Names are examples. */
export function ClassList({ t, activity }: { t: Dictionary; activity: readonly Activity[] }) {
  const { names, ...labels } = t.demos.board;
  return (
    <ul className="class-list">
      {activity.map((state, index) => (
        <li key={names[index]}>
          <span>{names[index]}</span>
          <span>
            {state === "answering" && <span className="dot" />}
            {labels[state]}
          </span>
        </li>
      ))}
    </ul>
  );
}
