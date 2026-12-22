/** The number of slides a request asks for ("Water cycle, 6 slides"), in any of the app's languages; null if none.
 *  Counts under three are left alone: "with 2 slides on rivers" describes a part, not the deck. With several numbers the
 *  largest is the deck ("12 slides, 3 slides of questions"). */
const WORDS = "slides?|diapositives?|diapos?|diapositivas?|folien?|slayt|слайд|स्लाइड|شرائح|شريحة|スライド|슬라이드|幻灯片|投影片";
const BEFORE = new RegExp(`(?<![\\p{Nd}.,])(\\p{Nd}{1,3})[\\s-]*(?:(?:枚|ページ|장|개|张|页)\\s*(?:の|의|的)?\\s*)?(?:${WORDS})`, "giu");
const AFTER = /(?:スライド|슬라이드|幻灯片|投影片)\s*(?:を|를|数)?\s*(\p{Nd}{1,3})\s*(?:枚|ページ|장|개|张|页)/gu;
const ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0xff10]; // Western, Arabic, Persian, Devanagari and full-width digits

const toNumber = (digits: string) => [...digits].reduce((n, ch) => {
  const code = ch.codePointAt(0) ?? 0;
  const zero = ZEROS.find((z) => code >= z && code < z + 10);
  return zero === undefined ? NaN : n * 10 + code - zero;
}, 0);

export function requestedSlides(request: string): number | null {
  const found = [BEFORE, AFTER].flatMap((re) => [...request.matchAll(re)].map((m) => toNumber(m[1] ?? "")));
  const usable = found.filter((n) => n >= 3 && n <= 100);
  return usable.length ? Math.max(...usable) : null;
}
