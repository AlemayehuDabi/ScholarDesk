import type { Dictionary } from "@/i18n/dictionary";
import { rich } from "@/i18n/rich";

type Line = keyof Dictionary["demos"]["tutor"];

const SHORT: readonly Line[] = ["opening", "right", "closing"];
const FULL: readonly Line[] = ["opening", "wrong", "hint", "right", "closing"];
const STUDENT: readonly Line[] = ["wrong", "right"];

/** `onLeaf` darkens the student's replies when the section behind them is white. */
export function TutorTalk({
  t,
  full = false,
  onLeaf = false,
}: {
  t: Dictionary;
  full?: boolean;
  onLeaf?: boolean;
}) {
  return (
    <div className="tutor">
      {(full ? FULL : SHORT).map((line) =>
        STUDENT.includes(line) ? (
          <p key={line} className={onLeaf ? "tutor-student bg-mist" : "tutor-student"}>
            {t.demos.tutor[line]}
          </p>
        ) : (
          <p key={line} className="tutor-voice">
            {rich(t.demos.tutor[line])}
          </p>
        ),
      )}
    </div>
  );
}
