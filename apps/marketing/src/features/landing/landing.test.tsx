import { render, screen, within } from "@testing-library/react";
import { getDictionary } from "@/i18n/dictionary";
import { CHAPTERS } from "./chapters";
import { LandingPage } from "./landing-page";

// jsdom has no font loading; the hero waits for it before drawing its thread.
beforeAll(() => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
});

describe.each(["en", "ar"] as const)("the landing page's contents in %s", (locale) => {
  const t = getDictionary(locale);

  it("jumps to a section that opens with the same chapter number", () => {
    const { container } = render(<LandingPage locale={locale} t={t} />);
    const contents = screen.getByRole("region", { name: t.landing.contents.title });
    for (const chapter of CHAPTERS) {
      const link = within(contents).getByRole("link", {
        name: new RegExp(t.nav[chapter.topic]),
      });
      expect(link).toHaveAttribute("href", `#${chapter.anchor}`);
      const section = container.querySelector(`section#${chapter.anchor}`);
      expect(section).not.toBeNull();
      expect(section?.querySelector(".eyebrow b")).toHaveTextContent(chapter.number);
    }
  });
});
