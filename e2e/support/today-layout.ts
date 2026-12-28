import type { Page } from "@playwright/test";

/** Wait for the saved layout before editing its widgets. */
export function customizeTodayButton(page: Page) {
  const loading = page.getByRole("status").filter({ hasText: "Loading Today layout…" });

  return page
    .getByRole("main")
    .filter({ hasNot: loading })
    .getByRole("button", { name: "Customize Today" });
}
