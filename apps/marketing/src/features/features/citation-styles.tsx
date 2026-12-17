"use client";

import { useState, type ReactNode } from "react";

/** One made-up reference in each style. References keep their own language and direction. */
const SAMPLES: readonly { style: string; reference: ReactNode }[] = [
  {
    style: "APA",
    reference: (
      <>
        Sandoval, M. (2004). The evolution of C4 photosynthesis: A synthesis.{" "}
        <i>Plant Evolution Review</i>.
      </>
    ),
  },
  {
    style: "MLA",
    reference: (
      <>
        Sandoval, M. “The Evolution of C4 Photosynthesis: A Synthesis.”{" "}
        <i>Plant Evolution Review</i>, 2004.
      </>
    ),
  },
  {
    style: "IEEE",
    reference: (
      <>
        [1] M. Sandoval, “The evolution of C4 photosynthesis: a synthesis,”{" "}
        <i>Plant Evolution Review</i>, 2004.
      </>
    ),
  },
  {
    style: "Harvard",
    reference: (
      <>
        Sandoval, M. (2004) ‘The evolution of C4 photosynthesis: a synthesis’,{" "}
        <i>Plant Evolution Review</i>.
      </>
    ),
  },
];

export function CitationStyles({ label }: { label: string }) {
  const [selected, setSelected] = useState(0);
  return (
    <div>
      <div className="segmented bg-leaf" role="group" aria-label={label}>
        {SAMPLES.map(({ style }, index) => (
          <button
            key={style}
            type="button"
            aria-pressed={index === selected}
            onClick={() => setSelected(index)}
          >
            {style}
          </button>
        ))}
      </div>
      <p className="citation-sample" lang="en" dir="ltr" aria-live="polite">
        {SAMPLES[selected]?.reference}
      </p>
    </div>
  );
}
