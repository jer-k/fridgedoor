import { Redacted } from "effect";
import { allDay, makeFakeGoogle, timed } from "@fridgedoor/calendar/testing/google";
import { cancelledDay, firstDay, movedDay, remoteGoogleId, timeZone, titles } from "./scenario.ts";

export function googleFixture() {
  const fake = makeFakeGoogle();
  fake.setPageSize(1);
  fake.addCalendar(remoteGoogleId, { summary: "Fixture calendar", timeZone, primary: true });

  const put = (id: string, summary: string) =>
    fake.putEvent(remoteGoogleId, {
      id,
      iCalUID: id,
      summary,
      start: allDay(movedDay),
      end: allDay("2026-03-09"),
    });

  const original = timed(`${movedDay}T08:00:00-07:00`, timeZone);
  fake.putEvent(remoteGoogleId, {
    id: "rehearsal",
    iCalUID: "rehearsal",
    summary: titles.series,
    start: timed(`${firstDay}T08:00:00-08:00`, timeZone),
    end: timed(`${firstDay}T09:00:00-08:00`, timeZone),
    recurrence: ["RRULE:FREQ=WEEKLY;COUNT=4"],
  });
  put("pickup", titles.removed);

  return {
    layer: fake.layer,
    credential: Redacted.value(fake.issueRefreshToken()),
    change: () => {
      fake.cancelEvent(remoteGoogleId, "pickup");
      put("delivery", titles.added);
      fake.putEvent(remoteGoogleId, {
        id: "rehearsal_moved",
        recurringEventId: "rehearsal",
        originalStartTime: original,
        start: timed(`${movedDay}T10:00:00-07:00`, timeZone),
        end: timed(`${movedDay}T11:00:00-07:00`, timeZone),
        summary: titles.moved,
      });
      fake.putEvent(remoteGoogleId, {
        id: "rehearsal_cancelled",
        recurringEventId: "rehearsal",
        originalStartTime: timed(`${cancelledDay}T08:00:00-07:00`, timeZone),
        status: "cancelled",
      });
    },
    revise: () => put("delivery", titles.revised),
    fail: () => fake.failNext("/events", { status: 403 }),
    recover: () => {
      fake.expireSyncTokens();
      fake.expireAccessTokens();
    },
    schedule: () => put("scheduled", titles.scheduled),
  };
}
