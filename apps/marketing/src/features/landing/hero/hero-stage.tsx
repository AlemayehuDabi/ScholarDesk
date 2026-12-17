"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { Chip } from "@/components/ui/chip";
import { fill } from "@/i18n/fill";
import { buildThread, type Thread } from "./thread";

export interface StageSource {
  source: string;
  page: string;
  content: ReactNode;
}

export interface StageLabels {
  chat: string;
  offline: string;
  question: string;
  answer: string;
  citation: string;
  sources: string;
}

const INITIAL_SOURCE = 1;
const FIRST_DRAW_DELAY = 350;

/** Select a citation and a brass thread runs to the passage it came from. */
export function HeroStage({
  labels,
  sources,
}: {
  labels: StageLabels;
  sources: readonly StageSource[];
}) {
  const [current, setCurrent] = useState(INITIAL_SOURCE);
  const [thread, setThread] = useState<Thread | null>(null);
  const [ready, setReady] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const book = useRef<HTMLDivElement>(null);
  const chips = useRef<(HTMLButtonElement | null)[]>([]);
  const pages = useRef<(HTMLElement | null)[]>([]);

  const measure = useCallback((): Thread | null => {
    const chip = chips.current[current];
    const page = pages.current[current];
    const passage = page?.querySelector("mark");
    const line = passage?.getClientRects()[0];
    if (!stage.current || !answer.current || !book.current || !chip || !page || !passage || !line) {
      return null;
    }
    const style = getComputedStyle(page);
    return buildThread({
      rtl: style.direction === "rtl",
      stage: stage.current.getBoundingClientRect(),
      chip: chip.getBoundingClientRect(),
      answer: answer.current.getBoundingClientRect(),
      book: book.current.getBoundingClientRect(),
      pagePadding: parseFloat(style.paddingLeft),
      // offsetTop ignores the page-turn transform, so the thread lands where the passage settles.
      passage: { top: passage.offsetTop, height: line.height },
    });
  }, [current]);

  // Wait for the fonts: the passage moves when they arrive.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    void document.fonts.ready.then(() => {
      if (!cancelled) timer = setTimeout(() => setReady(true), FIRST_DRAW_DELAY);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const update = () => setThread(measure());
    update();
    addEventListener("resize", update);
    return () => removeEventListener("resize", update);
  }, [ready, measure]);

  return (
    <div className="stage" ref={stage}>
      <div className="answer" ref={answer}>
        <div className="answer-bar">
          <b>{labels.chat}</b>
          <span className="tag">
            <span className="dot" />
            {labels.offline}
          </span>
        </div>
        <div className="answer-body">
          <p className="answer-question">{labels.question}</p>
          <p className="answer-text">
            {labels.answer.split(/\[(\d)\]/).map((part, position) => {
              if (position % 2 === 0) return part;
              const index = Number(part) - 1;
              return (
                <button
                  key={part}
                  ref={(element) => {
                    chips.current[index] = element;
                  }}
                  type="button"
                  className="chip"
                  aria-pressed={index === current}
                  aria-label={fill(labels.citation, {
                    number: part,
                    page: sources[index]?.page ?? "",
                  })}
                  onClick={() => setCurrent(index)}
                >
                  {part}
                </button>
              );
            })}
          </p>
          <div className="answer-sources" role="group" aria-label={labels.sources}>
            {sources.map((source, index) => (
              <button
                key={index}
                type="button"
                aria-pressed={index === current}
                onClick={() => setCurrent(index)}
              >
                <Chip>{index + 1}</Chip>
                <span>{source.source}</span>
                <span className="source-page">{source.page}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="book" ref={book}>
        {sources.map((source, index) => (
          <article
            key={index}
            ref={(element) => {
              pages.current[index] = element;
            }}
            className={clsx("book-page", index === current && "is-open")}
          >
            {source.content}
          </article>
        ))}
      </div>
      {thread && (
        // A new key restarts the drawing; a resize only moves the line.
        <svg key={current} className="thread" aria-hidden="true">
          <path pathLength="1" d={thread.path} />
          <circle r="3.5" cx={thread.start[0]} cy={thread.start[1]} />
          <circle className="thread-end" r="5" cx={thread.end[0]} cy={thread.end[1]} />
        </svg>
      )}
    </div>
  );
}
