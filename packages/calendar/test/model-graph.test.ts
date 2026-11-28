import { execFileSync } from "node:child_process";
import { test } from "vitest";

test("the calendar model loads without recurrence or ICS dependencies", () => {
  execFileSync(process.execPath, [
    "--input-type=module",
    "--eval",
    String.raw`
      import { registerHooks } from "node:module";

      const forbidden = /(?:^|\/)(?:rrule-temporal|ical\.js|timezones-ical-library)(?:\/|$)/;
      const serverModule = /\/(?:recurrence|edits|rrule-adapter|ics)\.ts$/;
      registerHooks({
        resolve(specifier, context, nextResolve) {
          const resolved = nextResolve(specifier, context);
          if (forbidden.test(specifier) || forbidden.test(resolved.url) || serverModule.test(resolved.url)) {
            throw new Error("Calendar model reached " + resolved.url);
          }
          return resolved;
        },
      });
      await import(process.argv[1]);
    `,
    import.meta.resolve("@fridgedoor/calendar/model"),
  ]);
});
