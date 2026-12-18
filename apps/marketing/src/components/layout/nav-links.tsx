"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
}

/** The ribbon marks the section you are in, including its sub-pages. */
export function NavLinks({ items }: { items: readonly NavItem[] }) {
  const pathname = usePathname() ?? "";
  return items.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={`${pathname}/`.startsWith(item.href) ? "page" : undefined}
    >
      {item.label}
    </Link>
  ));
}
