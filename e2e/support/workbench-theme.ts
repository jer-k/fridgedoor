import type { Page } from "@playwright/test";

export async function loadWorkbenchTheme(
  page: Page,
  ...names: ReadonlyArray<"calendar" | "carousel" | "lightbox">
) {
  for (const name of names) {
    await page.addStyleTag({ url: `/assets/${name}.css` });
  }
}
