import { LOCALES } from "./config";
import { getDictionary } from "./dictionary";

type Json = string | readonly Json[] | { readonly [key: string]: Json };

/** Flattens messages to `landing.facts.0.title` → text. */
function flatten(node: Json, path = ""): Map<string, string> {
  if (typeof node === "string") return new Map([[path, node]]);
  const entries = Object.entries(node).flatMap(([key, child]) => [
    ...flatten(child as Json, path ? `${path}.${key}` : key),
  ]);
  return new Map(entries);
}

const tags = (text: string) => [...new Set(text.match(/<(\w+)>/g) ?? [])].sort();
const placeholders = (text: string) => (text.match(/\{\w+\}|\[\d\]/g) ?? []).sort();

const english = flatten(getDictionary("en"));

describe.each(LOCALES.filter((locale) => locale !== "en"))("messages in %s", (locale) => {
  const messages = flatten(getDictionary(locale));

  it("has exactly the same entries as English", () => {
    expect([...messages.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it("leaves nothing empty", () => {
    expect([...messages].filter(([, text]) => !text.trim())).toEqual([]);
  });

  it("keeps every placeholder and citation", () => {
    const changed = [...messages].filter(
      ([key, text]) =>
        JSON.stringify(placeholders(text)) !== JSON.stringify(placeholders(english.get(key) ?? "")),
    );
    expect(changed).toEqual([]);
  });

  it("uses the same tags", () => {
    // A rewritten paragraph can differ in which words are deleted or inserted.
    const changed = [...messages].filter(
      ([key, text]) =>
        !key.startsWith("demos.refine.") &&
        JSON.stringify(tags(text)) !== JSON.stringify(tags(english.get(key) ?? "")),
    );
    expect(changed).toEqual([]);
  });
});

it("writes French punctuation with non-breaking spaces", () => {
  const loose = [...flatten(getDictionary("fr"))].filter(([, text]) => /« | [;:?!»%]/.test(text));
  expect(loose).toEqual([]);
});
