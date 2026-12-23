import { makeFakeCalDav, password } from "@fridgedoor/calendar/testing/caldav";
import { ics } from "../fake-ics-feed.ts";
import {
  changedSeries,
  delivery,
  originalSeries,
  pickup,
  revisedDelivery,
  scheduled,
} from "./ics-events.ts";

export function caldavFixture() {
  const fake = makeFakeCalDav({ icloud: true, pageSize: 1 });
  fake.put("rehearsal.ics", ics(...originalSeries));
  fake.put("pickup.ics", ics(pickup));

  return {
    layer: fake.layer,
    credential: password,
    change: () => {
      fake.put("rehearsal.ics", ics(...changedSeries));
      fake.remove("pickup.ics");
      fake.put("delivery.ics", ics(delivery));
    },
    revise: () => fake.put("delivery.ics", ics(revisedDelivery)),
    fail: () =>
      fake.respondOnce(({ method }) => method === "REPORT", new Response(null, { status: 503 })),
    recover: () => {
      const cursor = fake.requests
        .map(({ body }) => /<d:sync-token>token-(\d+)<\/d:sync-token>/.exec(body)?.[1])
        .findLast((value) => value !== undefined);

      if (cursor === undefined)
        throw new Error("Expected the household to use a CalDAV sync token");

      fake.expireToken(Number(cursor));
    },
    schedule: () => fake.put("scheduled.ics", ics(scheduled)),
  };
}
