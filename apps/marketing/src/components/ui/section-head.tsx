import type { ReactNode } from "react";

/** A section's headline on one side, its explanation and optional link on the other. */
export function SectionHead({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children?: ReactNode;
}) {
  return (
    <div className="section-head">
      <h2 className="heading-2">{title}</h2>
      {children ? (
        <div className="stack">
          <p className="lead">{lead}</p>
          {children}
        </div>
      ) : (
        <p className="lead">{lead}</p>
      )}
    </div>
  );
}
