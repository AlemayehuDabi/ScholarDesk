import { existsSync } from "node:fs";
import path from "node:path";
import { APP_SHOTS, appShotSrc, type AppShot } from "./images";
import { THEMES, themeImage } from "./themes";

const exists = (src: string) => existsSync(path.join(process.cwd(), "public", src));

it("has a file for every app screenshot", () => {
  const shots = Object.keys(APP_SHOTS) as AppShot[];
  expect(shots.filter((shot) => !exists(appShotSrc(shot)))).toEqual([]);
});

it("has two pages and two slides for every theme", () => {
  const images = ["page-behind", "page-front", "slide-title", "slide-chart"] as const;
  const missing = THEMES.flatMap((theme) => images.map((image) => themeImage(theme, image)));
  expect(missing.filter((src) => !exists(src))).toEqual([]);
});
