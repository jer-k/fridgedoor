import { Option, Predicate } from "effect";
import { AsyncResult } from "effect/reactivity";

export interface ReadOutage {
  readonly timestamp: number;
  readonly unreachable: boolean;
  readonly writesBlocked: boolean;
}

export const isTransientRead = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  AsyncResult.isFailure(result) &&
  !Option.exists(
    AsyncResult.error(result),
    (error) =>
      error === "missing" ||
      error === "invalid" ||
      (Predicate.hasProperty(error, "missing") && error.missing === true) ||
      (Predicate.hasProperty(error, "permanent") && error.permanent === true),
  );

/** Use with results from the requested cache key. Set dropPrevious on queries that change args. */
export function presentRead<A>(result: AsyncResult.AsyncResult<A, unknown>) {
  if (AsyncResult.isSuccess(result)) return { state: "ready", value: result.value } as const;

  if (AsyncResult.isInitial(result)) return { state: "loading" } as const;

  const previous = Option.getOrUndefined(result.previousSuccess);

  if (previous === undefined || !isTransientRead(result)) return { state: "error" } as const;

  return {
    state: "retained",
    value: previous.value,
    timestamp: previous.timestamp,
    unreachable: Option.exists(
      AsyncResult.error(result),
      (error) => Predicate.hasProperty(error, "unreachable") && error.unreachable === true,
    ),
  } as const;
}

export function shownReadValue<A>(result: AsyncResult.AsyncResult<A, unknown>): A | undefined {
  const read = presentRead(result);

  return "value" in read ? read.value : undefined;
}

export function combineReadOutages(reports: ReadonlyArray<ReadOutage | null>): ReadOutage | null {
  let summary: ReadOutage | null = null;

  for (const report of reports) {
    if (report === null) continue;

    summary =
      summary === null
        ? report
        : {
            timestamp: Math.min(summary.timestamp, report.timestamp),
            unreachable: summary.unreachable && report.unreachable,
            writesBlocked: summary.writesBlocked || report.writesBlocked,
          };
  }

  return summary;
}

export function outageForReads(
  results: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>>,
  writesBlocked: boolean,
): ReadOutage | null {
  return combineReadOutages(
    results.map((result) => {
      const read = presentRead(result);

      return read.state === "retained"
        ? { timestamp: read.timestamp, unreachable: read.unreachable, writesBlocked }
        : null;
    }),
  );
}

export function readOutageText(
  outage: ReadOutage,
  now: number,
  timeZone: string | undefined,
  locale?: string,
): string {
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeZone });
  const sameDay = day.format(outage.timestamp) === day.format(now);

  const updated = new Intl.DateTimeFormat(locale, {
    dateStyle: sameDay ? undefined : "medium",
    timeStyle: "short",
    timeZone,
  }).format(outage.timestamp);

  return `${outage.unreachable ? "Can’t reach the server." : "Couldn’t refresh."} Last updated ${updated}.`;
}
