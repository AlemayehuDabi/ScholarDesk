import { describe, expect, it } from "vitest";
import en from "@/locales/en/create.json";
import ar from "@/locales/ar/create.json";
import de from "@/locales/de/create.json";
import es from "@/locales/es/create.json";
import fr from "@/locales/fr/create.json";
import hi from "@/locales/hi/create.json";
import ja from "@/locales/ja/create.json";
import ko from "@/locales/ko/create.json";
import ptBR from "@/locales/pt-BR/create.json";
import tr from "@/locales/tr/create.json";
import zhHans from "@/locales/zh-Hans/create.json";
import { requestedSlides } from "./slideCount";

describe("requestedSlides", () => {
  it.each([
    ["Water cycle, 6 slides", 6],
    ["a 12-slide deck on the French Revolution", 12],
    ["Photosynthèse en 8 diapositives", 8],
    ["دورة الماء في ٦ شرائح", 6],
    ["Круговорот воды, 7 слайдов", 7],
    ["水循环，6 张幻灯片", 6],
    ["水の循環を6枚のスライドで", 6],
    ["물의 순환, 슬라이드 6장", 6],
    ["जल चक्र पर ६ स्लाइड", 6],
    ["12 slides, 3 slides of questions", 12],
  ])("reads %s", (request, n) => expect(requestedSlides(request)).toBe(n));

  it.each(["The causes of World War 2", "Biology for year 10", "Rivers, with 2 slides on erosion", "1500 slides", "Slide design in the 1990s", "Chapter 3 of 12", ""])(
    "finds no count in %j", (request) => expect(requestedSlides(request)).toBeNull());

  it("reads the count the way each language's own menu writes it", () => {
    for (const l of [en, ar, de, es, fr, hi, ja, ko, ptBR, tr, zhHans]) {
      expect(requestedSlides(l.studio.slides.replace("{{count}}", "9")), l.studio.slides).toBe(9);
    }
  });
});
