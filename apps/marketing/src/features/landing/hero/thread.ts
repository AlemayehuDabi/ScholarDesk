export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface ThreadInput {
  rtl: boolean;
  stage: Box;
  /** The citation that was selected. */
  chip: Box;
  answer: Box;
  book: Box;
  /** Horizontal padding of the open page. */
  pagePadding: number;
  /** First line of the passage, measured from the top of the page. */
  passage: { top: number; height: number };
}

export interface Thread {
  path: string;
  start: readonly [number, number];
  end: readonly [number, number];
}

const CORNER = 12;
/** Space below the citation: Arabic letters carry dots under the line. */
const DROP = { ltr: 4, rtl: 9 };

/**
 * The brass thread from a citation to the passage it cites, in the stage's coordinates.
 * Side by side, it crosses the gap in one curve. Stacked, it runs down the margin instead.
 * Distances are measured from the side where reading starts, then mirrored for Arabic.
 */
export function buildThread(input: ThreadInput): Thread {
  const { rtl, stage, chip, answer, book, pagePadding, passage } = input;
  const width = stage.right - stage.left;
  const startOf = (box: Box) => (rtl ? stage.right - box.right : box.left - stage.left);
  const endOf = (box: Box) => (rtl ? stage.right - box.left : box.right - stage.left);
  const px = (x: number) => Math.round((rtl ? width - x : x) * 10) / 10;
  const py = (y: number) => Math.round(y * 10) / 10;

  const fromX = endOf(chip) - 2;
  const fromY = chip.bottom - stage.top + (rtl ? DROP.rtl : DROP.ltr);
  const toY = book.top - stage.top + passage.top + passage.height * 0.55;
  const sideBySide = endOf(answer) < startOf(book);

  if (sideBySide) {
    const toX = startOf(book) + pagePadding - 13;
    const edge = endOf(answer);
    const gap = toX - edge;
    return {
      path:
        `M${px(fromX)} ${py(fromY)}H${px(edge - 6)}` +
        `C${px(edge + gap * 0.62)} ${py(fromY)} ${px(edge + gap * 0.3)} ${py(toY)} ${px(toX)} ${py(toY)}`,
      start: [px(fromX), py(fromY)],
      end: [px(toX), py(toY)],
    };
  }

  const margin = Math.min(endOf(answer) + 9, width + CORNER);
  const toX = endOf(book) - pagePadding + 9;
  return {
    path:
      `M${px(fromX)} ${py(fromY)}H${px(margin - CORNER)}` +
      `Q${px(margin)} ${py(fromY)} ${px(margin)} ${py(fromY + CORNER)}V${py(toY - CORNER)}` +
      `Q${px(margin)} ${py(toY)} ${px(margin - CORNER)} ${py(toY)}H${px(toX)}`,
    start: [px(fromX), py(fromY)],
    end: [px(toX), py(toY)],
  };
}
