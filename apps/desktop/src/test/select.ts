import { screen, waitFor } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** Pick an option of the app's custom dropdown (components/Select.tsx) the way a user does: open it, click the
 *  option. `value` is the option's value (e.g. "doc:d1"), not its visible label. Waits for the option to appear,
 *  so it also covers lists that fill in after data loads. */
export async function pickOption(user: UserEvent, trigger: HTMLElement, value: string): Promise<void> {
  await user.click(trigger);
  const list = await screen.findByRole("listbox");
  let option: HTMLElement | undefined;
  await waitFor(() => {
    option = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]')).find((o) => o.dataset.value === value);
    if (!option) throw new Error(`No option with value "${value}" in the open list`);
  });
  await user.click(option!);
}

/** Open an Astryx menu by its trigger's name and choose the radio row named `item`. */
export async function pickMenuItem(user: UserEvent, trigger: RegExp | string, item: string): Promise<void> {
  await user.click(screen.getByRole("button", { name: trigger }));
  await user.click(await screen.findByRole("menuitemradio", { name: item }));
}
