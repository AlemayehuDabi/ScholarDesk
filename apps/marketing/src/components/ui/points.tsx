import type { ReactNode } from "react";

/** Short explanations side by side, usually under a screenshot. */
export function Points({
  items,
  heading: Heading,
}: {
  items: readonly { title: string; body: ReactNode }[];
  heading: "h2" | "h3";
}) {
  return items.map((item) => (
    <div key={item.title}>
      <Heading className="heading-3">{item.title}</Heading>
      <p>{item.body}</p>
    </div>
  ));
}
