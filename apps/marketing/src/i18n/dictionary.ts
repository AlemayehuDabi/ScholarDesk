import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import type { Locale } from "./config";

/** English is the reference: a key missing from another language is a type error. */
export type Dictionary = typeof en;

const DICTIONARIES: Record<Locale, Dictionary> = { en, fr, ar };

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale];
}
