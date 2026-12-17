import ar from "../../messages/ar.json";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import fr from "../../messages/fr.json";
import hi from "../../messages/hi.json";
import ja from "../../messages/ja.json";
import ko from "../../messages/ko.json";
import ptBR from "../../messages/pt-BR.json";
import ru from "../../messages/ru.json";
import tr from "../../messages/tr.json";
import zhHans from "../../messages/zh-Hans.json";
import type { Locale } from "./config";

/** English is the reference: a key missing from another language is a type error. */
export type Dictionary = typeof en;

// Next.js needs static imports, so a new language adds one import and one line here (a test checks every entry in languages.json has one).
const DICTIONARIES: Record<Locale, Dictionary> = {
  en, fr, ar, es, "zh-Hans": zhHans, hi, "pt-BR": ptBR, ru, ja, de, ko, tr,
};

export function getDictionary(locale: Locale): Dictionary {
  const dictionary = DICTIONARIES[locale];
  if (!dictionary) throw new Error(`No messages for locale "${locale}"`);
  return dictionary;
}
