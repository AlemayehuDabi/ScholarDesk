import { describe, expect, it } from "vitest";
import { applyDocumentLanguage, buildResources, directionFor, LANGUAGES } from "./i18n";

function flatten(o: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" ? flatten(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe("i18n", () => {
  const res = buildResources();
  it("has every language", () => {
    expect(Object.keys(res).sort()).toEqual([...LANGUAGES].sort());
  });
  it("keeps all locales in sync (every UI string is translated)", () => {
    const namespaces = new Set(Object.values(res).flatMap((r) => Object.keys(r)));
    for (const ns of namespaces) {
      const base = flatten(res.en?.[ns] ?? {}).sort();
      for (const lang of LANGUAGES) {
        expect(flatten(res[lang]?.[ns] ?? {}).sort(), `${lang}/${ns}`).toEqual(base);
      }
    }
  });
  it("flips direction for Arabic", () => {
    expect(directionFor("ar")).toBe("rtl");
    expect(directionFor("fr")).toBe("ltr");
    applyDocumentLanguage("ar");
    expect(document.documentElement.dir).toBe("rtl");
    applyDocumentLanguage("en");
    expect(document.documentElement.dir).toBe("ltr");
  });
});
