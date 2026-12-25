import type { VersionInfo } from "../hooks";
import { say, type Entry } from "../slides/history";

type T = (key: string, values?: Record<string, unknown>) => string;

/** These lines of the slides' history speak of slides. A document has its own words for them (`history.doc`). */
const OWN = new Set(["created", "written", "renamed", "rewritten", "rewrittenMany", "edited", "editedMany", "added", "addedMany", "removed", "removedMany", "moved", "movedMany", "chart", "chartMany", "table", "tableMany", "picture", "pictureMany"]);

/** What happened to a document, in words, with its icon. `numbers` are the sections as the outline counts them. */
export function sayHere(e: Entry, t: T, language: string, all: VersionInfo[], numbers: string[]) {
  const words: T = (key, values = {}) => {
    const own = key.replace("history.did.", "");
    return OWN.has(own) ? t(`history.doc.${own}`, { ...values, n: numbers[Number(values.n) - 1] ?? values.n }) : t(key, values);
  };
  return say(e, words, language, all);
}
