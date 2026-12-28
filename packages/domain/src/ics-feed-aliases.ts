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

export const IcsFeedAlias = Schema.Struct({
  id: IcsFeedAliasId,
  label: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9 -]{0,58}[A-Za-z0-9])?$/u)),
});

export const IcsFeedAliasSubscription = Schema.Struct({
  ownerId: Schema.NullOr(Id),
  timeZone: Schema.optionalKey(TimeZone),
});

export type IcsFeedAliasSubscription = typeof IcsFeedAliasSubscription.Type;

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
