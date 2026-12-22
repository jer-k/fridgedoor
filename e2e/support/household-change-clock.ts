import type { Page } from "@playwright/test";

/**
 * Keep a healthy SSE connection in sync with a test that advances the page clock while awake.
 * The household stream uses LF lines. Inject comments only between events, even when a
 * delimiter spans network chunks.
 */
export const keepHouseholdChangesAlive = (page: Page) =>
  page.addInitScript(() => {
    const fetchResponse = window.fetch.bind(window);
    const comment = new TextEncoder().encode(": keepalive\n\n");

    window.fetch = async (input, init) => {
      const response = await fetchResponse(input, init);
      const url = new URL(response.url || location.href);

      if (
        url.origin !== location.origin ||
        url.pathname !== "/api/changes" ||
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("text/event-stream") ||
        response.body === null
      )
        return response;

      const reader = response.body.getReader();
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      let timer: number | undefined;
      let abort: (() => void) | undefined;
      let stopped = false;
      let atBoundary = true;
      let previous = 0;

      const stop = () => {
        stopped = true;
        window.clearInterval(timer);

        if (abort !== undefined) signal?.removeEventListener("abort", abort);
      };

      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          abort = () => {
            stop();
            controller.error(signal?.reason);
          };

          if (signal?.aborted) {
            abort();

            return;
          }

          timer = window.setInterval(() => {
            if (
              document.visibilityState === "visible" &&
              atBoundary &&
              (controller.desiredSize ?? 0) > 0
            )
              controller.enqueue(comment);
          }, 15_000);
          signal?.addEventListener("abort", abort, { once: true });
        },
        async pull(controller) {
          try {
            const next = await reader.read();

            if (stopped) return;

            if (next.done) {
              stop();
              controller.close();

              return;
            }

            for (const byte of next.value) {
              atBoundary = previous === 10 && byte === 10;
              previous = byte;
            }

            controller.enqueue(next.value);
          } catch (error) {
            if (stopped) return;

            stop();
            controller.error(error);
          }
        },
        cancel(reason) {
          stop();

          return reader.cancel(reason);
        },
      });

      return new Response(body, response);
    };
  });
