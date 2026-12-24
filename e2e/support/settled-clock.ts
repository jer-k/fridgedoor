import { expect, type Page, type Request } from "@playwright/test";

/** The page's own count of responses it hasn't handled yet. */
const unhandled = "fridgedoorUnhandledResponses";

/**
 * Fast-forward a page's fake clock only while no reads are running. The app gives up on
 * a read after a few seconds of page time, so a jump during one makes it fail, and a
 * paused clock never reaches the retry. A read has ended only once the app has handled
 * its response: a repeating read sets the timer for its next turn then, and a jump
 * before that skips the turn. Call this before the page loads. The household change
 * stream stays open, so it doesn't count.
 */
export function settledClock(page: Page) {
  const reads = new Set<Request>();

  page.on("request", (read) => {
    if (read.method() === "GET" && /\/api\/(?!changes)/u.test(read.url())) reads.add(read);
  });
  page.on("requestfinished", (read) => reads.delete(read));
  page.on("requestfailed", (read) => reads.delete(read));

  const counting = page.addInitScript((unhandled) => {
    let count = 0;
    Object.defineProperty(window, unhandled, { get: () => count });

    /** A message runs after everything the app does at once with a settled promise. */
    const nextTask = () =>
      new Promise<void>((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
          port1.close();
          resolve();
        };
        port2.postMessage(null);
      });

    const track = <A>(work: Promise<A>) => {
      count += 1;
      const handled = () => nextTask().then(() => (count -= 1));
      void work.then(handled, handled);

      return work;
    };

    const send = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = input instanceof Request ? input : undefined;
      const method = init?.method ?? request?.method ?? "GET";
      const url = request?.url ?? String(input);

      return method === "GET" && /\/api\/(?!changes)/u.test(url)
        ? track(send(input, init))
        : send(input, init);
    };

    const { arrayBuffer } = Response.prototype;
    Response.prototype.arrayBuffer = function () {
      return track(arrayBuffer.call(this));
    };
  }, unhandled);

  return async (ms: number) => {
    await counting;
    await expect
      .poll(
        async () =>
          reads.size + (await page.evaluate((name) => Reflect.get(window, name), unhandled)),
      )
      .toBe(0);
    await page.clock.fastForward(ms);
  };
}
