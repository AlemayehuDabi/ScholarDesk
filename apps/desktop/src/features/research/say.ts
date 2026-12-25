import { useCallback } from "react";
import { useTranslation } from "react-i18next";

/* The engine words its errors in English. The ones that can happen here have a text of their own in every language. */
const KNOWN: [RegExp, string][] = [
  [/open-access\) copy/i, "errors.noCopy"], [/did not give a pdf/i, "errors.notPdf"], [/too large to download/i, "errors.tooLarge"], [/download failed/i, "errors.download"],
  [/no reference list/i, "errors.noRefList"], [/not enough text/i, "errors.littleText"], [/no model is active/i, "errors.noModel"], [/research is switched off/i, "errors.off"], [/this item failed/i, "errors.item"],
  [/could not reach the model|model server error/i, "errors.noAnswer"],
];

/** What went wrong, for a person. Anything unknown is shown as it came, but never the name of a program error. */
export function useSay(): (error: unknown) => string {
  const { t } = useTranslation(["research", "common"]);
  return useCallback((error) => {
    const text = error instanceof Error ? error.message : String(error ?? ""), known = KNOWN.find(([says]) => says.test(text));
    return known ? t(known[1]) : !text || /^\w*(?:Error|Timeout|Exception)\b|failed to fetch|^job stream/i.test(text) ? t("common:errors.generic") : text;
  }, [t]);
}
