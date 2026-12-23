import type { Page } from "@playwright/test";

/**
 * Keep reads failing until the next click, including a tap or a key press on a button.
 * Failed reads retry every five seconds, so a read restored before the press can recover
 * by itself and remove the Retry button. Call this while the test's own failure is still
 * in place, then remove that failure and press Retry. Each path matches the end of a
 * request's path, which also keeps this route in place when a test calls `page.unroute(url)`.
 */
export async function failReadsUntilNextClick(page: Page, ...paths: readonly string[]) {
  let recovered = false;

  await page.evaluate(() => {
    delete document.documentElement.dataset["readsRecovered"];
    document.addEventListener(
      "click",
      () => {
        document.documentElement.dataset["readsRecovered"] = "true";
      },
      { capture: true, once: true },
    );
  });

  await page.route(
    ({ pathname }) => paths.some((path) => pathname.endsWith(path)),
    async (route) => {
      recovered ||= await page.evaluate(
        () => document.documentElement.dataset["readsRecovered"] === "true",
      );

      return recovered ? route.fallback() : route.abort();
    },
  );
}
