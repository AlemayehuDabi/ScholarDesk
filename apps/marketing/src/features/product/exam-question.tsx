"use client";

import { useRef, useState, type ReactNode } from "react";
import { rovingTarget } from "@/lib/roving";

export interface ExamLabels {
  title: string;
  clockLabel: string;
  progress: string;
  question: string;
  optionsLabel: string;
  letters: readonly string[];
  options: readonly string[];
}

const CLOCK = "18:42";
const INITIAL_CHOICE = 1;

export function ExamQuestion({ labels, why }: { labels: ExamLabels; why?: ReactNode }) {
  const [choice, setChoice] = useState(INITIAL_CHOICE);
  const options = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className="sheet exam">
      <div className="exam-top">
        <b className="heading-3">{labels.title}</b>
        <span className="exam-clock" role="timer" aria-label={labels.clockLabel}>
          {CLOCK}
        </span>
      </div>
      <p className="small muted mb-2">{labels.progress}</p>
      <p className="heading-3 text-[1.375rem]">{labels.question}</p>
      <div className="exam-options" role="radiogroup" aria-label={labels.optionsLabel}>
        {labels.options.map((option, index) => (
          <button
            key={option}
            ref={(element) => {
              options.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={index === choice}
            tabIndex={index === choice ? 0 : -1}
            onClick={() => setChoice(index)}
            onKeyDown={(event) => {
              const target = rovingTarget(event, index, labels.options.length);
              if (target === null) return;
              event.preventDefault();
              setChoice(target);
              options.current[target]?.focus();
            }}
          >
            <i>{labels.letters[index]}</i>
            {option}
          </button>
        ))}
      </div>
      {why && <p className="exam-why">{why}</p>}
    </div>
  );
}
