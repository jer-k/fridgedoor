import * as fakeIcs from "../fake-ics-feed.ts";
import {
  changedSeries,
  delivery,
  originalSeries,
  pickup,
  revisedDelivery,
  scheduled,
} from "./ics-events.ts";
import { icsFeedUrl } from "./scenario.ts";

export function icsFixture() {
  const fake = fakeIcs.makeFakeFeed();

  const snapshot = (etag: string, ...events: ReadonlyArray<string>) =>
    fake.replies.set(icsFeedUrl, { kind: "snapshot", etag, body: fakeIcs.ics(...events) });

  const changed = () => snapshot('"changed"', ...changedSeries, delivery);
  const revised = () => snapshot('"revised"', ...changedSeries, revisedDelivery);

  snapshot('"initial"', ...originalSeries, pickup);

  return {
    layer: fake.layer,
    credential: undefined,
    readValidators: () => fake.requests.slice(-2).map(({ etag }) => etag ?? null),
    change: changed,
    revise: revised,
    fail: () => fake.replies.set(icsFeedUrl, { kind: "status", status: 503 }),
    recover: revised,
    schedule: () => snapshot('"scheduled"', ...changedSeries, revisedDelivery, scheduled),
  };
}
