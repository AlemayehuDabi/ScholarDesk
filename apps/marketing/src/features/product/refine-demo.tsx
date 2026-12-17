"use client";

import { useState, type ReactNode } from "react";
import clsx from "clsx";
import { Check } from "lucide-react";
import { Icon } from "@/components/ui/icon";

export interface RefineVariant {
  id: string;
  label: string;
  icon: ReactNode;
  /** The paragraph with its `<del>` and `<ins>` marks. */
  diff: ReactNode;
}

type Status = "pending" | "accepted" | "rejected";

const STATUS_CLASS: Record<Status, string> = {
  pending: "",
  accepted: "is-accepted",
  rejected: "is-rejected",
};

/** Every quick action shows what it would change. Nothing sticks until it is accepted. */
export function RefineDemo({
  variants,
  labels,
}: {
  variants: readonly [RefineVariant, ...RefineVariant[]];
  labels: Record<Status, string> & { actions: string; accept: string; reject: string };
}) {
  const [active, setActive] = useState(variants[0].id);
  const [status, setStatus] = useState<Status>("pending");
  const variant = variants.find((item) => item.id === active) ?? variants[0];

  return (
    <div className="sheet refine">
      <div className="refine-bar" role="group" aria-label={labels.actions}>
        {variants.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === variant.id}
            onClick={() => {
              setActive(item.id);
              setStatus("pending");
            }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>
      <p className={clsx("refine-text", STATUS_CLASS[status])} aria-live="polite">
        {variant.diff}
      </p>
      <div className="refine-foot">
        <p className="small muted" role="status">
          {labels[status]}
        </p>
        <div className="row">
          <button
            type="button"
            className="btn btn-line btn-sm"
            onClick={() => setStatus("rejected")}
          >
            {labels.reject}
          </button>
          <button
            type="button"
            className="btn btn-green btn-sm"
            onClick={() => setStatus("accepted")}
          >
            <Icon as={Check} />
            {labels.accept}
          </button>
        </div>
      </div>
    </div>
  );
}
