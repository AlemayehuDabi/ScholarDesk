"use client";

import { useState } from "react";
import { Chip } from "@/components/ui/chip";

export interface Card {
  deck: string;
  due: string;
  question: string;
  answer: string;
  source: string;
  page: string;
}

export interface FlashcardLabels {
  flip: string;
  flipBack: string;
  answerLabel: string;
  rateLabel: string;
  ratings: readonly { label: string; interval: string }[];
}

export function Flashcard({ card, labels }: { card: Card; labels: FlashcardLabels }) {
  const [flipped, setFlipped] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="flashcard"
        aria-pressed={flipped}
        onClick={() => setFlipped((value) => !value)}
      >
        <span className="flashcard-inner">
          <span className="flashcard-face" aria-hidden={flipped}>
            <span className="flashcard-top">
              <span>{card.deck}</span>
              <span>{card.due}</span>
            </span>
            <span className="flashcard-text">{card.question}</span>
            <span className="flashcard-foot">
              <span className="muted">{labels.flip}</span>
              <Chip>{card.page}</Chip>
            </span>
          </span>
          <span className="flashcard-face flashcard-back" aria-hidden={!flipped}>
            <span className="flashcard-top">
              <span>{labels.answerLabel}</span>
              <span>{card.source}</span>
            </span>
            <span className="flashcard-text">{card.answer}</span>
            <span className="flashcard-foot">
              <span className="muted">{labels.flipBack}</span>
              <Chip>{card.page}</Chip>
            </span>
          </span>
        </span>
      </button>
      <div className="ratings" role="group" aria-label={labels.rateLabel}>
        {labels.ratings.map((rating) => (
          <span key={rating.label}>
            {rating.label}
            <small>{rating.interval}</small>
          </span>
        ))}
      </div>
    </div>
  );
}
