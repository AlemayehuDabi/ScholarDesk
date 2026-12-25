import { Hero } from "@/features/landing/hero/hero";
import { Ask } from "@/features/landing/sections/ask";
import { Classroom } from "@/features/landing/sections/classroom";
import { Contents } from "@/features/landing/sections/contents";
import { Create } from "@/features/landing/sections/create";
import { Facts } from "@/features/landing/sections/facts";
import { Languages } from "@/features/landing/sections/languages";
import { Laptop } from "@/features/landing/sections/laptop";
import { OpenSource } from "@/features/landing/sections/open-source";
import { People } from "@/features/landing/sections/people";
import { Practice } from "@/features/landing/sections/practice";
import { Privacy } from "@/features/landing/sections/privacy";
import { Problem } from "@/features/landing/sections/problem";
import { Questions } from "@/features/landing/sections/questions";
import { Refine } from "@/features/landing/sections/refine";
import { Research } from "@/features/landing/sections/research";
import { Start } from "@/features/landing/sections/start";
import type { PageContext } from "@/lib/page";

const SECTIONS = [
  Hero,
  Facts,
  Problem,
  Contents,
  Create,
  Refine,
  Ask,
  Practice,
  Research,
  Privacy,
  Classroom,
  People,
  Laptop,
  Start,
  Languages,
  OpenSource,
  Questions,
];

export function LandingPage(context: PageContext) {
  return SECTIONS.map((Section) => <Section key={Section.name} {...context} />);
}
