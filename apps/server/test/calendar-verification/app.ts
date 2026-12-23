import { Effect, Layer } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { fileURLToPath } from "node:url";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { staticApp } from "../../src/node/static-app.ts";

/** Registered sources and per-calendar locks still work, but nothing polls before approval. */
const manual = SyncScheduler.layer({
  concurrency: 1,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const assets = staticApp(fileURLToPath(new URL("../../../web/dist/", import.meta.url)));

const reads = new Set([
  "/api/health",
  "/api/google/accounts",
  "/api/caldav/accounts",
  "/api/calendars",
  "/api/occurrences",
  "/api/changes",
  "/api/members",
  "/api/household/time-zone",
  "/api/announcements",
  "/api/kitchen-timers",
]);

const canRead = (path: string) =>
  reads.has(path) ||
  /^\/api\/calendars\/[^/]+(?:\/events\/[^/]+)?$/u.test(path) ||
  /^\/api\/displays\/[\w-]+(?:\/(?:appearance|night-schedule|screensaver|reminders))?$/u.test(
    path,
  ) ||
  path === "/calendar" ||
  path.startsWith("/assets/") ||
  path.startsWith("/icons/") ||
  /^\/[\w.-]+\.(?:svg|png|webmanifest|woff2)$/u.test(path);

const restrict = (revision: string) =>
  HttpRouter.middleware(
    (route) =>
      Effect.gen(function* () {
        const { headers, method, url } = yield* HttpServerRequest.HttpServerRequest;
        const host = headers.host;
        const path = url.split("?", 1)[0] ?? "";

        const local =
          host !== undefined &&
          /^127\.0\.0\.1:\d{1,5}$/u.test(host) &&
          (headers.origin === undefined || headers.origin === `http://${host}`) &&
          (headers["sec-fetch-site"] === undefined ||
            headers["sec-fetch-site"] === "same-origin" ||
            headers["sec-fetch-site"] === "none");

        const refresh =
          method === "POST" &&
          headers.origin === undefined &&
          headers["x-fridgedoor-build"] === revision &&
          /^\/api\/calendars\/[^/]+\/refresh$/u.test(url);

        if (!local || !(refresh || (method === "GET" && canRead(path)))) {
          return HttpServerResponse.empty({ status: 403 });
        }

        return HttpServerResponse.setHeader(yield* route, "x-fridgedoor-build", revision);
      }),
    { global: true },
  );

/** Only the private launcher and a restarted, pre-linked provider fixture use this composition. */
export const verificationApp = (revision: string) =>
  HttpRouter.serve(Layer.mergeAll(apiLayer(manual), assets, restrict(revision)), {
    disableListenLog: true,
    disableLogger: true,
  });
