import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDictionary } from "@/i18n/dictionary";
import { ExamQuestion } from "./exam-question";
import { Flashcard } from "./flashcard";
import { Ram } from "./ram";
import { Refine } from "./refine";
import { Studio } from "./studio";

const en = getDictionary("en");
const fr = getDictionary("fr");

beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

describe("theme studio", () => {
  it("shows the selected theme's own pages", async () => {
    render(<Studio t={en}>formats</Studio>);
    await userEvent.click(screen.getByRole("tab", { name: "Obsidian" }));
    expect(screen.getByRole("tab", { name: "Obsidian" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByAltText("Obsidian theme, first page")).toHaveAttribute(
      "src",
      expect.stringContaining(encodeURIComponent("/img/themes/obsidian/page-behind.webp")),
    );
    expect(screen.getByText("dark documents and talks")).toBeInTheDocument();
  });

  it("moves with the arrow keys and wraps around", async () => {
    render(<Studio t={en}>formats</Studio>);
    screen.getByRole("tab", { name: "Editorial" }).focus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(screen.getByRole("tab", { name: "Résumé" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Résumé" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("refine", () => {
  it("accepts, rejects, and starts over for another action", async () => {
    const { container } = render(<Refine t={en} sample="lab" />);
    const text = container.querySelector(".refine-text");
    await userEvent.click(screen.getByRole("button", { name: "Accept change" }));
    expect(text).toHaveClass("is-accepted");
    expect(screen.getByRole("status")).toHaveTextContent("Accepted and saved");
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(text).toHaveClass("is-rejected");
    await userEvent.click(screen.getByRole("button", { name: "Translate" }));
    expect(text).not.toHaveClass("is-rejected");
    expect(container.querySelector('ins[lang="fr"]')).toHaveTextContent("La RuBisCO");
    expect(screen.getByRole("status")).toHaveTextContent("Nothing changes until you accept it.");
  });
});

describe("memory picker", () => {
  it("suggests a model and writes sizes the local way", async () => {
    const { unmount } = render(<Ram locale="en" t={en} title="t" lead="l" />);
    expect(screen.getByText("Qwen3 4B")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "4 GB" }));
    expect(screen.getByText("Qwen3 1.7B")).toBeInTheDocument();
    expect(screen.getByText("1.1 GB, downloaded once")).toBeInTheDocument();
    unmount();
    render(<Ram locale="fr" t={fr} title="t" lead="l" />);
    expect(screen.getByText(/^2,5 Go/)).toBeInTheDocument();
  });
});

it("turns the flashcard over and back", async () => {
  render(<Flashcard card={en.demos.flashcard.cards.calvin} labels={en.demos.flashcard} />);
  const card = screen.getByRole("button");
  await userEvent.click(card);
  expect(card).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(card);
  expect(card).toHaveAttribute("aria-pressed", "false");
});

it("moves through the exam answers with the arrow keys", async () => {
  render(<ExamQuestion labels={en.demos.exam} />);
  screen.getByRole("radio", { checked: true }).focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.getByRole("radio", { checked: true })).toHaveTextContent("Water stops reaching");
});
