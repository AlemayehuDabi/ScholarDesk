import type { ReactNode } from "react";

/** A section's headline on one side, its explanation and optional link on the other. */
export function SectionHead({
  title,
  lead,
  eyebrow,
  children,
}: {
  title: string;
  lead: string;
  /** A label above the headline, usually a chapter number. */
  eyebrow?: ReactNode;
  children?: ReactNode;
}) {
  const heading = <h2 className="heading-2">{title}</h2>;
  return (
    <div className="section-head">
      {eyebrow ? (
        <div>
          {eyebrow}
          {heading}
        </div>
      ) : (
        heading
      )}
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
