import { screen, waitFor } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** Animate UI keeps the page inert until the portalled list finishes closing. */
export async function chooseCalendarOption(
  user: UserEvent,
  trigger: string,
  name: RegExp,
) {
  await user.click(screen.getByTestId(trigger));
  await user.click(await screen.findByRole("option", { name }));
  await waitFor(() => {
    if (
      document.body.style.pointerEvents === "none" ||
      screen.queryByRole("listbox")
    )
      throw new Error("Calendar select is still open");
  });
}
