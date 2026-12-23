import { expect, type Page, type Request } from "@playwright/test";

/**
 * Fast-forward a page's fake clock only while no reads are running. The app gives up on
 * a read after a few seconds of page time, so a jump during one makes it fail, and a
 * paused clock never reaches the retry. Call this before the page loads. The household
 * change stream stays open, so it doesn't count.
 */
export function settledClock(page: Page) {
  const reads = new Set<Request>();

  page.on("request", (read) => {
    if (read.method() === "GET" && /\/api\/(?!changes)/u.test(read.url())) reads.add(read);
  });
  page.on("requestfinished", (read) => reads.delete(read));
  page.on("requestfailed", (read) => reads.delete(read));

  return async (ms: number) => {
    await expect.poll(() => reads.size).toBe(0);
    await page.clock.fastForward(ms);
  };
}
