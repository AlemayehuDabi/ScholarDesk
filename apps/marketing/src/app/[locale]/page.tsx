import { PageMain } from "@/components/layout/page-main";
import { Hero } from "@/features/landing/hero/hero";
import { Ask } from "@/features/landing/sections/ask";
import { Classroom } from "@/features/landing/sections/classroom";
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
import { pageContext, pageMetadata, type LocalePageProps } from "@/lib/page";

export const generateMetadata = pageMetadata("home");

const SECTIONS = [
  Hero,
  Facts,
  Problem,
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

export default async function LandingPage({ params }: LocalePageProps) {
  const context = await pageContext(params);
  return (
    <PageMain locale={context.locale}>
      {SECTIONS.map((Section) => (
        <Section key={Section.name} {...context} />
      ))}
    </PageMain>
  );
}
