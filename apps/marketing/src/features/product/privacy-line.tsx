import { Globe, Monitor } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import type { Dictionary } from "@/i18n/dictionary";

/** The brass line: what stays on the computer, and the few things that can cross. */
export function PrivacyLine({
  t,
  heading: Heading,
  inside,
  outside,
  outsideItems,
  switchLabel,
  className,
}: {
  t: Dictionary;
  heading: "h2" | "h3";
  inside: string;
  outside: string;
  outsideItems: readonly { title: string; body: string }[];
  switchLabel?: string;
  className?: string;
}) {
  return (
    <div className={className ? `privacy-line ${className}` : "privacy-line"}>
      <div className="line-inside">
        <Heading>
          <Icon as={Monitor} />
          {inside}
        </Heading>
        <ul className="inside-list">
          {t.demos.privacyLine.insideItems.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <div className="line-outside">
        <Heading>
          <Icon as={Globe} />
          {outside}
        </Heading>
        <ul className="outside-list">
          {outsideItems.map((item) => (
            <li key={item.title}>
              <b>{item.title}</b>
              <span>{item.body}</span>
            </li>
          ))}
        </ul>
        {switchLabel && (
          <p className="switch mt-5.5">
            <i />
            {switchLabel}
          </p>
        )}
      </div>
    </div>
  );
}
