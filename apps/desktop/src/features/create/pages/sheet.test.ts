import { describe, expect, it } from "vitest";
import { titled, toSheet } from "./sheet";

const page = (sections: string, css = "") => `<!doctype html><html lang="en" dir="ltr"><head><style>:root { color-scheme: light; }
body { margin: 0; } main { max-width: 46rem; padding: 28mm 25mm; } tbody td { color: red; } ${css}</style></head><body><main><header class="cover"><h1>Essay</h1></header>${sections}</main></body></html>`;
const parts = (html: string) => { const el = document.createElement("div"); el.innerHTML = html; return el; };

describe("a page made from the web export", () => {
  it("keeps the theme's own style, with the sheet in place of the window", () => {
    const s = toSheet(page("<section><h2>Introduction</h2><p>Text</p></section>"));
    expect(s.css).toContain(".sheet { margin: 0; }");
    expect(s.css).toContain(":host { color-scheme: light; }");
    expect(s.css).toContain("tbody td"); // only the page's own body, not every word that ends in it
    expect(s.css).toContain("column-width: calc(210mm - 2 * 25mm)"); // the theme's margins
    expect(s).toMatchObject({ lang: "en", rtl: false });
    expect(parts(s.html).textContent).toBe("EssayIntroductionText");
  });

  it("says what an empty section of a template will cover, and leaves written ones alone", () => {
    const s = toSheet(page("<section><h2>Introduction</h2></section><section><h2>Method</h2><p>We measured.</p></section><section><h2>End</h2></section>"), { covers: ["What it is about", "How", ""] });
    expect([...parts(s.html).querySelectorAll("section")].map((x) => x.textContent)).toEqual(["IntroductionWhat it is about", "MethodWe measured.", "End"]);
  });

  it("takes only the start of a long text for a small picture", () => {
    const long = Array.from({ length: 40 }, (_, i) => `<p>${i} ${"word ".repeat(100)}</p>`).join("");
    const first = parts(toSheet(page(`<section><h2>One</h2>${long}</section>`), { start: true }).html);
    expect(first.querySelectorAll("p").length).toBeLessThan(20);
    expect(first.querySelector("p")).toHaveTextContent(/^0 word/);
    expect(parts(toSheet(page(`<section><h2>One</h2>${long}</section>`)).html).querySelectorAll("p")).toHaveLength(40);
  });

  it("drops everything that could run", () => {
    const s = toSheet(page('<section><h2>One</h2><img src="x" onerror="alert(1)"><script>alert(2)</script><iframe src="https://a.example"></iframe></section>'));
    expect(s.html).not.toMatch(/onerror|script|iframe/);
    expect(s.html).toContain("<img");
  });

  it("can stand under another title, whatever is in it", () => {
    const s = titled(toSheet(page("")), "Cats & <b>dogs</b> for $1");
    expect(parts(s.html).querySelector("h1")).toHaveTextContent("Cats & <b>dogs</b> for $1");
    expect(parts(s.html).querySelector("b")).toBeNull();
  });

  it("is an error when the answer is no page", () => { expect(() => toSheet("")).toThrow(); });
});
