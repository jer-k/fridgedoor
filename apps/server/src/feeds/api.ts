import { FridgedoorApi } from "@fridgedoor/domain/api";
import { NotFound } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { mapSubscriptionErrors } from "../calendars/errors.ts";
import { CalDavCalendars } from "./caldav-calendars.ts";
import { GoogleCalendars } from "./google-calendars.ts";
import { IcsSubscriptions } from "./ics-subscriptions.ts";

export const IcsFeedAliasesHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "icsFeedAliases",
  Effect.fn(function* (handlers) {
    const { listAliases, subscribeAlias } = yield* IcsSubscriptions;

    return handlers
      .handle("list", listAliases)
      .handle("subscribe", ({ params, payload }) =>
        subscribeAlias(params.aliasId, payload).pipe(mapSubscriptionErrors),
      );
  }),
);

export const GoogleHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "google",
  Effect.fn(function* (handlers) {
    const google = yield* GoogleCalendars;

    return handlers
      .handle("status", () => Effect.succeed(google.status()))
      .handle("listAccounts", () => google.listAccounts())
      .handle("connect", ({ payload }) => google.connect(payload.refreshToken))
      .handle("disconnect", ({ params }) =>
        google
          .disconnect(params.accountId)
          .pipe(Effect.catchTag("NotFound", ({ id }) => new NotFound({ id }))),
      )
      .handle("listCalendars", ({ params }) =>
        google
          .listCalendars(params.accountId)
          .pipe(Effect.catchTag("NotFound", ({ id }) => new NotFound({ id }))),
      )
      .handle("startAuthorization", ({ payload }) => google.startAuthorization(payload.loginHint))
      .handle("completeAuthorization", ({ query }) => google.completeAuthorization(query));
  }),
);

export const CalDavHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "caldav",
  Effect.fn(function* (handlers) {
    const caldav = yield* CalDavCalendars;

    return handlers
      .handle("listAccounts", () => caldav.listAccounts())
      .handle("connect", ({ payload }) => caldav.connect(payload))
      .handle("disconnect", ({ params }) =>
        caldav.disconnect(params.accountId).pipe(Effect.mapError(({ id }) => new NotFound({ id }))),
      )
      .handle("listCalendars", ({ params }) =>
        caldav
          .listCalendars(params.accountId)
          .pipe(Effect.catchTag("NotFound", ({ id }) => new NotFound({ id }))),
      );
  }),
);
