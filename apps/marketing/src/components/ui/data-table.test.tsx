import { render, screen, within } from "@testing-library/react";
import { DataTable } from "./data-table";

it("heads each row with its first cell and can hide the first column's heading", () => {
  render(
    <DataTable
      columns={["What", "Student", "Teacher"]}
      rows={[["Files", "Stay here", "Never sent"]]}
      hideFirstColumn
    />,
  );
  expect(screen.getByRole("rowheader", { name: "Files" })).toBeInTheDocument();
  const what = screen.getByRole("columnheader", { name: "What" });
  expect(within(what).getByText("What")).toHaveClass("sr-only");
});

it("leaves every cell plain when asked", () => {
  render(<DataTable plain rows={[["Revise for an exam", "Study"]]} />);
  expect(screen.queryByRole("rowheader")).not.toBeInTheDocument();
  expect(screen.getAllByRole("cell")).toHaveLength(2);
});
