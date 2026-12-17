import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import type { Locale } from "./config";

/** English is the reference: a key missing from another language is a type error. */
export type Dictionary = typeof en;

// Next.js needs static imports, so a new language adds one import and one line here (a test checks every entry in languages.json has one).
const DICTIONARIES: Record<Locale, Dictionary> = { en, fr, ar };

export function getDictionary(locale: Locale): Dictionary {
  const dictionary = DICTIONARIES[locale];
  if (!dictionary) throw new Error(`No messages for locale "${locale}"`);
  return dictionary;
}
