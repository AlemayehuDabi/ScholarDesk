import { byline } from "./matrix";
import type { RefEntry } from "./types";
import { isolate } from "@/lib/bidi";

type Csl = RefEntry["csl"] | null | undefined;
/** The family names of a publication's authors, or the whole name of a group. */
export const namesOf = (csl: Csl): string[] => (csl?.author ?? []).map((a) => a.family ?? a.literal ?? "").filter(Boolean);
/** "Haddad et al., 2006", in the order of the interface also where the names are in other letters. */
export const bylineOf = (csl: Csl, etAl: string): string => byline(namesOf(csl).map(isolate), csl?.issued?.["date-parts"]?.[0]?.[0], etAl);
