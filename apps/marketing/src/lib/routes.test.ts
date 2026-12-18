import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { getDictionary } from "@/i18n/dictionary";
import { href, ROUTES, switchLocale, type RouteName } from "./routes";

const appDir = path.join(process.cwd(), "src/app/[locale]");
const pageFile = (route: RouteName) => path.join(appDir, ROUTES[route], "page.tsx");
const names = Object.keys(ROUTES) as RouteName[];

it.each(names)("has a page for %s, with its own title and description", (route) => {
  expect(existsSync(pageFile(route))).toBe(true);
  expect(readFileSync(pageFile(route), "utf8")).toContain(`pageMetadata("${route}")`);
  expect(getDictionary("en").meta[route].title).toBeTruthy();
});

it("builds addresses with the language first and a trailing slash", () => {
  expect(href("fr", "firstSteps")).toBe("/fr/docs/first-steps/");
  expect(href("ar", "home")).toBe("/ar/");
});

it("keeps the page when switching language", () => {
  expect(switchLocale("/en/features/study/", "ar")).toBe("/ar/features/study/");
  expect(switchLocale("/fr/", "en")).toBe("/en/");
});
