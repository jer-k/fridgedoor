import type { Page } from "@playwright/test";

/** Opt a visual test into the neutral theme on the base-only Workbench. */
export async function loadWorkbenchTheme(
  page: Page,
  ...names: ReadonlyArray<"calendar" | "carousel" | "lightbox">
) {
  for (const name of names) {
    await page.addStyleTag({ url: `/assets/${name}.css` });
  }
}
