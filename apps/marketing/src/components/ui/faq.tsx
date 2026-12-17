import { Plus } from "lucide-react";
import { Icon } from "./icon";

export function Faq({
  items,
  openFirst = false,
}: {
  items: readonly { question: string; answer: string }[];
  openFirst?: boolean;
}) {
  return (
    <div className="faq">
      {items.map((item, index) => (
        <details key={item.question} open={openFirst && index === 0}>
          <summary>
            {item.question}
            <Icon as={Plus} />
          </summary>
          <p>{item.answer}</p>
        </details>
      ))}
    </div>
  );
}
