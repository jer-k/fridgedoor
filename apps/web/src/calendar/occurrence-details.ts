import { isTransientRead, shownReadValue } from "#domain/read-outage";
import type { Occurrence } from "@fridgedoor/calendar/model";
import { AsyncResult } from "effect/reactivity";
import type { Html } from "effect/ui/html";
import { calendarDayRange, occurrencesOnDay } from "#domain/day-range";

type OccurrenceRead = AsyncResult.AsyncResult<ReadonlyArray<Occurrence>, unknown> | undefined;

/** A permanent read failure can no longer support an open occurrence snapshot. */
export const isFinalOccurrenceFailure = (result: OccurrenceRead) =>
  result !== undefined && AsyncResult.isFailure(result) && !isTransientRead(result);

/** An empty settled result is distinct from a result that is still loading or failed. */
export function settledOccurrences(result: OccurrenceRead) {
  return result && AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;
}

/** Keep the opener's day when the occurrence still appears there. */
export function occurrenceDay(
  occurrence: Occurrence,
  days: ReadonlyArray<string>,
  preferredDay: string,
  timeZone: string,
) {
  const appearsOn = (day: string) =>
    occurrencesOnDay([occurrence], calendarDayRange(Temporal.PlainDate.from(day), timeZone))
      .length > 0;

  return days.includes(preferredDay) && appearsOn(preferredDay)
    ? preferredDay
    : days.find(appearsOn);
}

/** Explain why the saved occurrence is read-only while its replacement is unavailable. */
export function occurrenceDetailsStatus<M>(h: Html.H<M>, result: OccurrenceRead, retry: M) {
  return result && AsyncResult.isFailure(result)
    ? h.div(
        h.p.attr("role", "alert").children("Couldn’t refresh this event."),
        h.button
          .class("calendar-action")
          .attr("type", "button")
          .on("click", retry)
          .children("Retry event details"),
      )
    : h.p.attr("role", "status").children("Updating event details…");
}

/** A day summary needs its own recovery action while the calendar behind it is inert. */
export function scheduleStatus<M>(
  h: Html.H<M>,
  dateLabel: string,
  result: OccurrenceRead,
  retry: M,
) {
  if (result && shownReadValue(result) !== undefined) return null;

  return {
    title: `Schedule for ${dateLabel}`,
    content:
      result && AsyncResult.isFailure(result)
        ? h.div(
            h.p.attr("role", "alert").children("Couldn’t refresh this schedule."),
            h.button
              .class("calendar-action")
              .attr("type", "button")
              .on("click", retry)
              .children("Retry schedule"),
          )
        : h.p.attr("role", "status").children("Updating schedule…"),
  };
}
