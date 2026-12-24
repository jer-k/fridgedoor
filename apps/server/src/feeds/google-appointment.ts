import type { GoogleEventFields } from "@fridgedoor/calendar/google";
import { InvalidCalendarRequest, type GoogleAppointment } from "@fridgedoor/domain/calendar";
import { Effect, Predicate } from "effect";

export const googleFields = (event: GoogleAppointment) =>
  Effect.try({
    try: (): GoogleEventFields => {
      const { start, end, title: summary, description = "", location = "" } = event;

      const fields = {
        summary,
        description,
        location,
        ...(event.rrule && { recurrence: [`RRULE:FREQ=${event.rrule.freq}`] }),
      };

      if (
        Predicate.isTagged(start, "Date") &&
        Predicate.isTagged(end, "Date") &&
        start.value < end.value
      ) {
        return { ...fields, start: { date: start.value }, end: { date: end.value } };
      }

      if (
        !Predicate.isTagged(start, "ZonedDateTime") ||
        !Predicate.isTagged(end, "ZonedDateTime") ||
        start.timeZone !== end.timeZone ||
        start.value >= end.value
      )
        throw new RangeError();
      const { timeZone } = start;

      const time = (value: string) => ({
        dateTime: Temporal.PlainDateTime.from(value)
          .toZonedDateTime(timeZone, { disambiguation: "reject" })
          .toInstant()
          .toString(),
        timeZone,
      });

      return { ...fields, start: time(start.value), end: time(end.value) };
    },
    catch: () =>
      new InvalidCalendarRequest({
        message: "Choose an end after the start and unambiguous times in one zone.",
      }),
  });
