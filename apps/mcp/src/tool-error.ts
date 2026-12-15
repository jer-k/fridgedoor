import type { FridgedoorApi } from "@fridgedoor/domain/api";
import { Predicate, Schema } from "effect";
import type { HttpClientError } from "effect/http";
import type { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

export class HouseholdToolError extends Schema.TaggedError<
  HouseholdToolError,
  { readonly brand: unique symbol }
>()("HouseholdToolError", { code: Schema.String, message: Schema.String }) {}

/** The error types depend on the endpoint invoked through the generated API client. */
export type ApiFailure =
  | HttpClientError.HttpClientError
  | Schema.SchemaError
  | HttpApiEndpoint.Errors<
      HttpApiGroup.Endpoints<(typeof FridgedoorApi.groups)[keyof typeof FridgedoorApi.groups]>
    >;

const advice = new Map(
  Object.entries({
    NotFound: "The resource was not found. List the resources and use a current ID.",
    Conflict:
      "The write conflicts with current state. Refetch the resource and review before retrying.",
    ReadOnlyCalendar:
      "Events in ICS, Google and CalDAV calendars are read-only. Use a local calendar.",
    InvalidCalendarRequest:
      "The calendar request was rejected. Check source, event scope, dates and time zone.",
    SubscriptionFeedError:
      "The calendar source could not be read. Check the subscription in the app.",
    CalendarFeedUnavailable: "The calendar feed is unavailable. Try again later.",
    GoogleNotConfigured: "Google Calendar is disabled. Check the server configuration.",
    GoogleRequestFailed: "Google Calendar rejected the request. Check the connection in the app.",
    CalDavRequestFailed: "CalDAV rejected the request. Check the connection in the app.",
    InvalidDinnerRange: "Use a half-open range of 1 to 31 local calendar days.",
    InvalidPreparationRequest:
      "The preparation request is invalid. Refresh the preparation choices and revisions.",
    InvalidTaskRequest:
      "The task request is invalid. Check the schedule, occurrence key, slot and board time zone.",
    UnknownTaskMember:
      "The task references an unknown member. Fetch the member list and check the assignments.",
    InvalidWeatherSettings:
      "Check the settings revision, units and coordinates in tenths of a degree.",
    WeatherConfigurationDisabled: "This installation does not allow weather configuration.",
    DatabaseUnavailable: "The household database is unavailable. Try again later.",
    HttpClientError:
      "The household API request failed. Check API availability and verify the outcome before retrying a write.",
    SchemaError:
      "The request or response did not match the household API schema. Check the tool arguments and server version.",
    HttpApiDecodeError:
      "The API rejected the request. Check the tool arguments and required revisions.",
  }),
);

export function toolError(error: ApiFailure, conflictAdvice?: string): HouseholdToolError {
  const tag = Predicate.hasProperty(error, "_tag") ? error._tag : undefined;
  const code = Predicate.isString(tag) && advice.has(tag) ? tag : "ApiError";

  const message =
    (code === "Conflict" ? conflictAdvice : undefined) ??
    advice.get(code) ??
    "The household API rejected the operation. Check the current state before retrying.";

  return new HouseholdToolError({ code, message: `${code}: ${message}` });
}
