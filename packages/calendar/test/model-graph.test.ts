import { execFileSync } from "node:child_process";
import { test } from "vitest";

test.each(["model", "layout", "ui", "ui/month", "ui/mini-month", "ui/time-grid"])(
  "the calendar %s loads within its browser dependency boundary",
  (entry) => {
    execFileSync(process.execPath, [
      "--input-type=module",
      "--eval",
      String.raw`
      import { registerHooks } from "node:module";

      const forbidden = /(?:^|\/)(?:@fridgedoor\/carousel|packages\/carousel|rrule-temporal|saxes|ical\.js|timezones-ical-library|temporal-polyfill|polyfill)(?:\/|$)/;
      const uiKit = /(?:^|\/)@effect\/ui-kit(?:\/|$)/;
      const allowUiKit = process.argv[2] === "ui/mini-month";
      const serverModule = /\/(?:recurrence|edits|rrule-adapter|ics|time|sync|(?:google|caldav)(?:-[a-z]+)?)\.ts$|\/calendar\/src\/sql\//;
      registerHooks({
        resolve(specifier, context, nextResolve) {
          const resolved = nextResolve(specifier, context);
          if (
            forbidden.test(specifier) ||
            forbidden.test(resolved.url) ||
            serverModule.test(resolved.url) ||
            (!allowUiKit && (uiKit.test(specifier) || uiKit.test(resolved.url)))
          ) {
            throw new Error("Browser calendar entry reached " + resolved.url);
          }
          return resolved;
        },
      });
      Reflect.deleteProperty(globalThis, "Temporal");
      await import(process.argv[1]);
    `,
      import.meta.resolve(`@fridgedoor/calendar/${entry}`),
      entry,
    ]);
  },
);
