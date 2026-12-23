import { describe, expect, it } from "vitest";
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

  it.each(["9 slides", "9 شرائح", "9 Folien", "9 diapositivas", "9 diapositives", "9 स्लाइड", "スライド 9 枚", "슬라이드 9장", "9 slayt", "9 张幻灯片"])(
    "reads a bare count: %s", (request) => expect(requestedSlides(request)).toBe(9));
});
