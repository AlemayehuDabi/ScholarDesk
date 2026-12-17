"use client";

import { useState } from "react";
import { DEFAULT_MEMORY, MAX_MEMORY } from "./ram-models";

export interface RamOption {
  memory: number;
  size: number;
  label: string;
  model: string;
  disk: string;
  advice: string;
}

export interface RamLabels {
  title: string;
  lead: string;
  group: string;
  model: string;
  disk: string;
  goodFor: string;
  ticks: readonly string[];
}

const share = (gigabytes: number) => `${(gigabytes / MAX_MEMORY) * 100}%`;

/** Shows how much of the computer's memory the suggested model takes. */
export function RamPicker({
  options,
  labels,
}: {
  options: readonly [RamOption, ...RamOption[]];
  labels: RamLabels;
}) {
  const [memory, setMemory] = useState(DEFAULT_MEMORY);
  const option = options.find((item) => item.memory === memory) ?? options[0];
  return (
    <>
      <div className="section-head">
        <h2 className="heading-2">{labels.title}</h2>
        <div>
          <p className="lead mb-5">{labels.lead}</p>
          <div className="segmented" role="group" aria-label={labels.group}>
            {options.map((item) => (
              <button
                key={item.memory}
                type="button"
                aria-pressed={item.memory === option.memory}
                onClick={() => setMemory(item.memory)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="ram">
        <div className="ram-bar" aria-hidden="true">
          <div className="ram-have" style={{ width: share(option.memory) }} />
          <div className="ram-use" style={{ width: share(option.size) }} />
        </div>
        <div className="ram-tick" aria-hidden="true">
          {labels.ticks.map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
        <dl className="ram-out" aria-live="polite">
          <div>
            <dt>{labels.model}</dt>
            <dd>
              <bdi>{option.model}</bdi>
            </dd>
          </div>
          <div>
            <dt>{labels.disk}</dt>
            <dd>{option.disk}</dd>
          </div>
          <div>
            <dt>{labels.goodFor}</dt>
            <dd>{option.advice}</dd>
          </div>
        </dl>
      </div>
    </>
  );
}
