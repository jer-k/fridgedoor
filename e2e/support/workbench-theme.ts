import type { Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

const themes = {
  calendar: "../../packages/calendar/src/ui/default.css",
  carousel: "../../packages/components/src/carousel/default.css",
  lightbox: "../../packages/components/src/lightbox/default.css",
};

/** Opt a visual test into the neutral theme on the base-only Workbench. */
export async function loadWorkbenchTheme(page: Page, ...names: ReadonlyArray<keyof typeof themes>) {
  for (const name of names) {
    const path = fileURLToPath(new URL(themes[name], import.meta.url));

    await page.addStyleTag({ url: `/@fs${path}?direct` });
  }
}
