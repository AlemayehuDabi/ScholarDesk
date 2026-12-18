import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDictionary } from "@/i18n/dictionary";
import { CitationStyles } from "./citation-styles";
import { VersionBranches } from "./version-branches";

it("shows the reference in the style that is pressed", async () => {
  render(<CitationStyles label="Citation style" />);
  expect(screen.getByRole("button", { name: "APA" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "IEEE" }));
  expect(screen.getByRole("button", { name: "IEEE" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(/^\[1\] M\. Sandoval/)).toHaveAttribute("dir", "ltr");
});

it("draws the version history from the other side in Arabic", () => {
  const firstVersion = (locale: "en" | "ar") => {
    const { container, unmount } = render(
      <VersionBranches locale={locale} t={getDictionary(locale)} />,
    );
    const x = container.querySelector("circle")?.getAttribute("cx");
    unmount();
    return Number(x);
  };
  expect(firstVersion("en")).toBe(60);
  expect(firstVersion("ar")).toBe(1220);
});
