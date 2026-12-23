// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- The test harness owns its fake feed and injects its client layer.
import { makeFakeFeed } from "../fake-ics-feed.ts";
import {
  changedSeries,
  delivery,
  ics,
  originalSeries,
  pickup,
  revisedDelivery,
  scheduled,
} from "./ics-events.ts";
import { icsFeedUrl } from "./scenario.ts";

export function icsFixture() {
  const fake = makeFakeFeed();

  const snapshot = (etag: string, ...events: ReadonlyArray<string>) =>
    fake.replies.set(icsFeedUrl, { kind: "snapshot", etag, body: ics(...events) });

  const changed = () => snapshot('"changed"', ...changedSeries, delivery);
  const revised = () => snapshot('"revised"', ...changedSeries, revisedDelivery);

  snapshot('"initial"', ...originalSeries, pickup);

  return {
    layer: fake.layer,
    credential: undefined,
    change: changed,
    revise: revised,
    fail: () => fake.replies.set(icsFeedUrl, { kind: "status", status: 503 }),
    recover: revised,
    schedule: () => snapshot('"scheduled"', ...changedSeries, revisedDelivery, scheduled),
  };
}
