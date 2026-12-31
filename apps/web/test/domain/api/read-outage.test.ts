import { expect, it } from "@effect/vitest";
import { Cause, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { outageForReads, presentRead, readOutageText } from "#domain/api/read-outage";

const previous = AsyncResult.success("dinner", { timestamp: 1 });

const failed = (
  error:
    | string
    | { readonly permanent?: boolean; readonly missing?: boolean; readonly unreachable?: boolean },
  previousSuccess = Option.some(previous),
  waiting = false,
) => AsyncResult.failure(Cause.fail(error), { previousSuccess, waiting });

it("distinguishes loads, successes and failures with or without a saved value", () => {
  expect(presentRead(AsyncResult.initial(true))).toEqual({ state: "loading" });
  expect(presentRead(previous)).toEqual({ state: "ready", value: "dinner" });
  expect(presentRead(failed("unavailable", Option.none()))).toEqual({ state: "error" });
  expect(presentRead(failed("unavailable", Option.some(previous), true))).toEqual({
    state: "retained",
    value: "dinner",
    timestamp: 1,
    unreachable: false,
  });

  for (const error of ["missing", "invalid", { missing: true }, { permanent: true }]) {
    expect(presentRead(failed(error))).toEqual({ state: "error" });
  }
});

it("uses the oldest displayed read and describes mixed failures conservatively", () => {
  const later = Option.some(AsyncResult.success("chores", { timestamp: 7 }));

  const outage = outageForReads(
    [
      failed({ unreachable: true }, later),
      failed("unavailable"),
      failed("missing"),
      failed({ unreachable: true }, Option.none()),
    ],
    true,
  );

  expect(outage).toEqual({ timestamp: 1, unreachable: false, writesBlocked: true });
  expect(outageForReads([previous], false)).toBeNull();
});

it("formats in the display zone and adds the date after local midnight", () => {
  const timestamp = Date.parse("2026-12-22T07:42:00Z");
  const outage = { timestamp, unreachable: true, writesBlocked: false };
  const timeZone = "America/Los_Angeles";

  expect(readOutageText(outage, timestamp + 1, timeZone, "en-US")).toBe(
    "Can’t reach the server. Last updated 11:42 PM.",
  );
  expect(readOutageText(outage, timestamp + 3_600_000, timeZone, "en-US")).toBe(
    "Can’t reach the server. Last updated Dec 21, 2026, 11:42 PM.",
  );
});
