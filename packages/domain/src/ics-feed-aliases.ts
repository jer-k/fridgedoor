import { TimeZone } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import {
  CalendarErrors,
  CalendarFeedUnavailable,
  StoredCalendar,
  SubscriptionFeedError,
} from "./calendar.ts";
import { Id } from "./shared.ts";

/** Random, lowercase UUID v4 assigned when an operator provisions an ICS feed alias. */
export const IcsFeedAliasId = Schema.String.check(
  Schema.isUUID(4),
  Schema.isPattern(/^[a-f0-9-]+$/u),
);

/** The only public fields of a provisioned ICS feed alias. */
export const IcsFeedAlias = Schema.Struct({
  id: IcsFeedAliasId,
  label: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9 -]{0,58}[A-Za-z0-9])?$/u)),
});

/** Initial alias subscription ownership and optional time zone for floating event times. */
export const IcsFeedAliasSubscription = Schema.Struct({
  ownerId: Schema.NullOr(Id),
  timeZone: Schema.optionalKey(TimeZone),
});

/** Decoded alias subscription creation input. */
export type IcsFeedAliasSubscription = typeof IcsFeedAliasSubscription.Type;

/** Browse provisioned private ICS aliases and create their subscriptions using stable alias IDs. */
export class IcsFeedAliasesGroup extends HttpApiGroup.make("icsFeedAliases").add(
  HttpApiEndpoint.get("list", "/api/ics-feed-aliases", {
    success: Schema.Array(IcsFeedAlias),
  }),
  HttpApiEndpoint.put("subscribe", "/api/ics-feed-aliases/:aliasId/subscription", {
    params: { aliasId: IcsFeedAliasId },
    payload: IcsFeedAliasSubscription,
    success: StoredCalendar,
    error: [
      ...CalendarErrors,
      SubscriptionFeedError.pipe(HttpApiSchema.status(422)),
      CalendarFeedUnavailable.pipe(HttpApiSchema.status(500)),
    ],
  }),
) {}
