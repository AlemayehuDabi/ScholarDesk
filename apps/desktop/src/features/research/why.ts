import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useSay } from "./say";

/* What can go wrong while a matrix is made or changed. The reason of a paper that failed is part of the saved table, where
   the engine wrote it in English. The last one is the app itself, when it does not reach the engine. */
const WHY: [RegExp, string][] = [
  [/no readable text/i, "matrix.why.noText"], [/not ready yet/i, "matrix.why.notReady"], [/could not reach the model|model server error/i, "matrix.why.noAnswer"], [/did not return valid/i, "matrix.why.badAnswer"],
  [/failed to fetch|load failed|networkerror/i, "common:status.backendDown"],
];

/** Why something in a matrix did not work, for a person. */
export function useWhy(): (error: unknown) => string {
  const { t } = useTranslation(["research", "common"]), say = useSay();
  return useCallback((error) => {
    const text = error instanceof Error ? error.message : String(error ?? ""), known = WHY.find(([words]) => words.test(text));
    return known ? t(known[1]) : say(text);
  }, [t, say]);
}
