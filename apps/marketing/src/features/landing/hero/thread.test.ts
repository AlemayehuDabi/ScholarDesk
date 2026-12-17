import { buildThread, type Box, type ThreadInput } from "./thread";

const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});

const sideBySide: ThreadInput = {
  rtl: false,
  stage: box(0, 0, 1000, 700),
  chip: box(300, 200, 320, 220),
  answer: box(0, 30, 500, 600),
  book: box(560, 0, 1000, 690),
  pagePadding: 50,
  passage: { top: 100, height: 20 },
};

const stacked: ThreadInput = {
  ...sideBySide,
  stage: box(0, 0, 400, 1400),
  chip: box(100, 200, 120, 220),
  answer: box(0, 0, 390, 600),
  book: box(0, 640, 390, 1280),
};

/** The same scene seen in a mirror. */
function mirrored(input: ThreadInput): ThreadInput {
  const { left, right } = input.stage;
  const flip = (b: Box): Box => ({
    ...b,
    left: left + right - b.right,
    right: left + right - b.left,
  });
  return {
    ...input,
    rtl: true,
    chip: flip(input.chip),
    answer: flip(input.answer),
    book: flip(input.book),
  };
}

it("starts under the citation and ends beside the passage", () => {
  const thread = buildThread(sideBySide);
  expect(thread.start).toEqual([318, 224]);
  expect(thread.end).toEqual([597, 111]);
  expect(thread.path).toMatch(/^M318 224H494C.* 597 111$/);
});

it("runs down the margin when the book is below the answer", () => {
  const thread = buildThread(stacked);
  expect(thread.end).toEqual([349, 751]);
  expect(thread.path).toContain("V739");
  expect(thread.path).not.toContain("C");
});

it.each([sideBySide, stacked])("is the mirror image in Arabic", (input) => {
  const ltr = buildThread(input);
  const rtl = buildThread(mirrored(input));
  const width = input.stage.right - input.stage.left;
  expect(rtl.start[0]).toBe(width - ltr.start[0]);
  expect(rtl.end).toEqual([width - ltr.end[0], ltr.end[1]]);
});
