import type { ReactNode } from "react";
import clsx from "clsx";
import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { href, type RouteName } from "@/lib/routes";

type Target = { locale: Locale; to: RouteName } | { url: string };

type LinkProps = Target & { children: ReactNode; className?: string };

function resolve(target: Target): string {
  return "url" in target ? target.url : href(target.locale, target.to);
}

export function TextLink({ children, className, ...target }: LinkProps) {
  return (
    <Link className={clsx("link", className)} href={resolve(target)}>
      {children}
    </Link>
  );
}

type Tone = "brass" | "green" | "line";

const TONES: Record<Tone, string> = { brass: "btn-brass", green: "btn-green", line: "btn-line" };

export function ButtonLink({
  children,
  className,
  tone,
  small = false,
  ...target
}: LinkProps & { tone: Tone; small?: boolean }) {
  return (
    <Link className={clsx("btn", TONES[tone], small && "btn-sm", className)} href={resolve(target)}>
      {children}
    </Link>
  );
}
