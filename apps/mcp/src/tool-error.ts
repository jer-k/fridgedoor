import type { FridgedoorApi } from "@fridgedoor/domain/api";
import { Match, Predicate, Schema, SchemaIssue } from "effect";
import { HttpClientError } from "effect/http";
import type { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

const DecodeIssue = Schema.Struct({
  path: Schema.Array(Schema.String),
  message: Schema.String,
});

export class HouseholdToolError extends Schema.TaggedError<
  HouseholdToolError,
  { readonly brand: unique symbol }
>()("HouseholdToolError", {
  code: Schema.String,
  message: Schema.String,
  id: Schema.optionalKey(Schema.String),
  memberId: Schema.optionalKey(Schema.String),
  timeZone: Schema.optionalKey(Schema.String),
  rewardId: Schema.optionalKey(Schema.String),
  available: Schema.optionalKey(Schema.Int),
  starCost: Schema.optionalKey(Schema.Int),
  detail: Schema.optionalKey(Schema.String),
  maxDays: Schema.optionalKey(Schema.Int),
  issues: Schema.optionalKey(Schema.Array(DecodeIssue)),
}) {}

/** The error types depend on the endpoint invoked through the generated API client. */
export type ApiFailure =
  | HttpClientError.HttpClientError
  | Schema.SchemaError
  | HttpApiEndpoint.Errors<
      HttpApiGroup.Endpoints<(typeof FridgedoorApi.groups)[keyof typeof FridgedoorApi.groups]>
    >;

const advice = new Map(
  Object.entries({
    PhotoRejected:
      "Review the private library in administration. Do not send images or photo credentials to MCP.",
    PairingLimited:
      "Wait one minute and retry pairing in the browser. Never request a pairing code or token.",
    AdminRequired:
      "Ask the administrator to make this change in a browser at /admin. Never request credentials or retry through MCP.",
    AdminForbidden:
      "This installation blocks the change. Ask the operator to check the admin configuration. Never request credentials or retry through MCP.",
    AllowanceReviewRequired:
      "Call allowances_review for this member. Confirm approval or decline for each pending earning. Settle any balance before removing a member. Record a payment only if it happened, or clear a credit with a confirmed reason. Refetch the chore or member and review the change before retrying.",
    NotFound: "The resource was not found. List the resources and use a current ID.",
    Conflict:
      "The write conflicts with current state. Refetch the resource and review before retrying.",
    HouseholdTimeZoneMismatch:
      "Call household_time_zone_get and refresh the board or checklist in the current zone before making a new change.",
    ReadOnlyCalendar:
      "Use a local calendar. Google publishing requires an explicitly permitted link and an approved Google event command.",
    InvalidCalendarRequest:
      "The calendar request was rejected. Check source, event scope, dates and time zone.",
    SubscriptionFeedError:
      "The calendar source could not be read. Check the subscription in the app.",
    CalendarFeedUnavailable: "The calendar feed is unavailable. Try again later.",
    GoogleWriteUnconfirmed:
      "Google may have saved this change. Refresh the calendar and inspect events first. For a create, retry only with the original requestId, linkId and identical event. Never allocate another ID for this attempt.",
    GoogleNotConfigured: "Google Calendar is disabled. Check the server configuration.",
    InvalidDinnerRange: "Use a half-open range of 1 to 31 local calendar days.",
    InvalidWeekGroceries:
      "Start a fresh review with seven valid dates and an empty pantryExcludedIds array. Confirm pantry omissions and selections using individual source IDs from that review.",
    RewardReviewChanged:
      "Read rewards_list and rewards_get_member again. Review the current member, reward and cost with the user. For redemption, get fresh confirmation before using a new request ID.",
    InsufficientRewardStars:
      "Wait until the member has enough available stars or ask the user to choose a different active reward. Review and confirm again before spending.",
    WeekGroceriesChanged:
      "Start a fresh dinners_review_week_groceries call with pantryExcludedIds set to []. Review the current lines and matches with the user, then confirm any new pantry omissions, selections and destination.",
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
  }),
);

const formatIssues = SchemaIssue.makeFormatterStandardSchemaV1();

function decodeIssues(error: Schema.SchemaError) {
  return formatIssues(error.issue).issues.map(({ path, message }) => ({
    path: (path ?? []).map((segment) =>
      String(Predicate.hasProperty(segment, "key") ? segment.key : segment),
    ),
    message,
  }));
}

function publicFields(
  error: ApiFailure,
): Omit<typeof HouseholdToolError.Encoded, "_tag" | "code" | "message"> {
  return Match.value(error).pipe(
    Match.tags({
      AllowanceReviewRequired: ({ id, memberId }) => ({ id, memberId }),
      NotFound: ({ id }) => ({ id, detail: `Resource ID: ${id}` }),
      Conflict: ({ id }) => ({ id, detail: `Resource ID: ${id}` }),
      HouseholdTimeZoneMismatch: ({ timeZone }) => ({
        timeZone,
        detail: `Current household time zone: ${timeZone}`,
      }),
      ReadOnlyCalendar: ({ id }) => ({ id, detail: `Calendar ID: ${id}` }),
      UnknownTaskMember: ({ memberId }) => ({ memberId, detail: `Member ID: ${memberId}` }),
      InvalidTaskRequest: ({ message }) => ({ detail: message }),
      InvalidCalendarRequest: ({ message }) => ({ detail: message }),
      InvalidPreparationRequest: ({ message }) => ({ detail: message }),
      InvalidDinnerRange: ({ maxDays }) => ({ maxDays, detail: `Maximum range: ${maxDays} days` }),
      InvalidWeekGroceries: ({ reason }) => ({ detail: `Invalid ${reason}` }),
      WeekGroceriesChanged: ({ listId }) => ({ id: listId, detail: `List ID: ${listId}` }),
      RewardReviewChanged: ({ memberId, rewardId }) => ({ memberId, rewardId }),
      InsufficientRewardStars: ({ memberId, rewardId, available, starCost }) => ({
        memberId,
        rewardId,
        available,
        starCost,
        detail: `Available stars: ${available}. Reward cost: ${starCost}`,
      }),
      SchemaError: (error) => ({ issues: decodeIssues(error), detail: error.message }),
      HttpClientError: ({ reason }) =>
        reason instanceof HttpClientError.DecodeError && Schema.isSchemaError(reason.cause)
          ? { issues: decodeIssues(reason.cause), detail: reason.cause.message }
          : {},
    }),
    Match.orElse(() => ({})),
  );
}

export function toolError(error: ApiFailure, conflictAdvice?: string): HouseholdToolError {
  const code = advice.has(error._tag) ? error._tag : "ApiError";

  const recovery =
    (code === "Conflict" ? conflictAdvice : undefined) ??
    advice.get(code) ??
    "The household API rejected the operation. Check the current state before retrying.";

  const fields = publicFields(error);
  const detail = fields.detail?.trim().replace(/\.$/, "");
  const message = detail ? `${code}: ${detail}. ${recovery}` : `${code}: ${recovery}`;

  return new HouseholdToolError({ ...fields, code, message });
}
