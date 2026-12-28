import { test as base } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { drawDialog } from "./draw-dialog.ts";

export { expect, type Browser, type Locator, type Page } from "@playwright/test";

const orchard = fileURLToPath(
  new URL("../../apps/web/src/components/orchard.css", import.meta.url),
);

/** Pay WebKit's first blurred shadow paint once per browser, before any test uses it. */
export const test = base.extend({
  browser: [
    async ({ browser, browserName }, use) => {
      if (browserName === "webkit") {
        const page = await browser.newPage();

        try {
          await page.setContent(`<dialog open style="width: 400px; height: 240px; margin: 40px auto;
            border-radius: var(--fd-orchard-panel-radius); box-shadow: var(--fd-orchard-panel-shadow)"></dialog>`);
          await page.addStyleTag({ path: orchard });
          await drawDialog(page.getByRole("dialog"));
        } finally {
          await page.close();
        }
      }

      await use(browser);
    },
    { scope: "worker" },
  ],
});
