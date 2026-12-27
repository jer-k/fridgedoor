import type { Page } from "@playwright/test";

/** The timer summary can move into the button's tap target when the layout arrives. */
export function customizeTodayButton(page: Page) {
  const loading = page.getByRole("status").filter({ hasText: "Loading Today layout…" });

  return page
    .getByRole("main")
    .filter({ hasNot: loading })
    .getByRole("button", { name: "Customize Today" });
}
