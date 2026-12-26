import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Context, Effect, Layer, Struct } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";

type Groups = HttpApiClient.ForApi<typeof FridgedoorApi>;

/**
 * A client limited to one household area's API groups. Each area's client
 * is its own service, so a query or Command names the areas it reaches.
 */
type AreaClient<Name extends keyof Groups> = Pick<Groups, Name>;

const areaClient = <const Names extends ReadonlyArray<keyof Groups>>(
  ...names: Names
): Effect.Effect<AreaClient<Names[number]>, never, HttpClient.HttpClient> =>
  Effect.map(HttpApiClient.make(FridgedoorApi), Struct.pick(names));

/** Administration and display association requests carry the deliberate-write marker. Authentication stays in the browser. */
const adminClient = <
  Name extends
    | "calendars"
    | "admin"
    | "members"
    | "householdTimeZone"
    | "displayPairing"
    | "namedDisplays"
    | "photoLibrary"
    | "wallPhotos",
>(
  name: Name,
) =>
  Effect.map(
    HttpApiClient.make(FridgedoorApi, {
      transformClient: HttpClient.mapRequest((request) =>
        request.method === "GET"
          ? request
          : HttpClientRequest.setHeader(request, "X-Fridgedoor-Admin", "1"),
      ),
    }),
    Struct.pick([name]),
  );

export class AdminApi extends Context.Service<AdminApi, AreaClient<"admin">>()(
  "fridgedoor/AdminApi",
) {
  static readonly layer = Layer.effect(this, adminClient("admin"));
}

export class GooglePermissionsApi extends Context.Service<
  GooglePermissionsApi,
  AreaClient<"calendars">
>()("fridgedoor/GooglePermissionsApi") {
  static readonly layer = Layer.effect(this, adminClient("calendars"));
}

export class DisplayPairingApi extends Context.Service<
  DisplayPairingApi,
  AreaClient<"displayPairing">
>()("fridgedoor/DisplayPairingApi") {
  static readonly layer = Layer.effect(this, adminClient("displayPairing"));
}

export class PhotoLibraryApi extends Context.Service<PhotoLibraryApi, AreaClient<"photoLibrary">>()(
  "fridgedoor/PhotoLibraryApi",
) {
  static readonly layer = Layer.effect(this, adminClient("photoLibrary"));
}

export class WallPhotosApi extends Context.Service<WallPhotosApi, AreaClient<"wallPhotos">>()(
  "fridgedoor/WallPhotosApi",
) {
  static readonly layer = Layer.effect(this, adminClient("wallPhotos"));
}

export class NamedDisplaysApi extends Context.Service<
  NamedDisplaysApi,
  AreaClient<"namedDisplays">
>()("fridgedoor/NamedDisplaysApi") {
  static readonly layer = Layer.effect(this, adminClient("namedDisplays"));
}

/** Server health. */
export class SystemApi extends Context.Service<SystemApi, AreaClient<"system">>()(
  "fridgedoor/SystemApi",
) {
  static readonly layer = Layer.effect(this, areaClient("system"));
}

/** Build the household stream client with a transport scoped to a single connection. */
export const changesEndpoint = <E, R>(httpClient: HttpClient.HttpClient.With<E, R>) =>
  HttpApiClient.endpoint(FridgedoorApi, { group: "changes", endpoint: "stream", httpClient });

/** Shared household time zone. */
export class HouseholdTimeZoneApi extends Context.Service<
  HouseholdTimeZoneApi,
  AreaClient<"householdTimeZone">
>()("fridgedoor/HouseholdTimeZoneApi") {
  static readonly layer = Layer.effect(this, adminClient("householdTimeZone"));
}

/** Household members. */
export class MembersApi extends Context.Service<MembersApi, AreaClient<"members">>()(
  "fridgedoor/MembersApi",
) {
  static readonly layer = Layer.effect(this, adminClient("members"));
}

/** Calendars and events, including event travel and departures. */
export class CalendarApi extends Context.Service<CalendarApi, AreaClient<"calendars" | "events">>()(
  "fridgedoor/CalendarApi",
) {
  static readonly layer = Layer.effect(this, areaClient("calendars", "events"));
}

/** ICS feed aliases and Google and CalDAV calendar connections. */
export class CalendarFeedsApi extends Context.Service<
  CalendarFeedsApi,
  AreaClient<"icsFeedAliases" | "google" | "caldav">
>()("fridgedoor/CalendarFeedsApi") {
  static readonly layer = Layer.effect(this, areaClient("icsFeedAliases", "google", "caldav"));
}

/** Departure preparation checklists. */
export class DeparturePreparationApi extends Context.Service<
  DeparturePreparationApi,
  AreaClient<"departurePreparation">
>()("fridgedoor/DeparturePreparationApi") {
  static readonly layer = Layer.effect(this, areaClient("departurePreparation"));
}

/** Tasks, their occurrences and task views. */
export class TasksApi extends Context.Service<TasksApi, AreaClient<"tasks" | "taskViews">>()(
  "fridgedoor/TasksApi",
) {
  static readonly layer = Layer.effect(this, areaClient("tasks", "taskViews"));
}

/** Task recognition settings and review. */
export class TaskRecognitionApi extends Context.Service<
  TaskRecognitionApi,
  AreaClient<"taskRecognition">
>()("fridgedoor/TaskRecognitionApi") {
  static readonly layer = Layer.effect(this, areaClient("taskRecognition"));
}

/** Household reward catalog, member goals, and redemption history. */
export class RewardsApi extends Context.Service<RewardsApi, AreaClient<"rewards">>()(
  "fridgedoor/RewardsApi",
) {
  static readonly layer = Layer.effect(this, areaClient("rewards"));
}

/** Household allowance settings, reviews and bookkeeping. */
export class AllowancesApi extends Context.Service<AllowancesApi, AreaClient<"allowances">>()(
  "fridgedoor/AllowancesApi",
) {
  static readonly layer = Layer.effect(this, areaClient("allowances"));
}

/** Shared lists, shopping aisles and list templates. */
export class ListsApi extends Context.Service<ListsApi, AreaClient<"lists" | "listTemplates">>()(
  "fridgedoor/ListsApi",
) {
  static readonly layer = Layer.effect(this, areaClient("lists", "listTemplates"));
}

/** Meals and planned dinners. */
export class MealsApi extends Context.Service<MealsApi, AreaClient<"dinners" | "meals">>()(
  "fridgedoor/MealsApi",
) {
  static readonly layer = Layer.effect(this, areaClient("dinners", "meals"));
}

/** Countdowns. */
export class CountdownsApi extends Context.Service<CountdownsApi, AreaClient<"countdowns">>()(
  "fridgedoor/CountdownsApi",
) {
  static readonly layer = Layer.effect(this, areaClient("countdowns"));
}

/** Shared household announcements. */
export class AnnouncementsApi extends Context.Service<
  AnnouncementsApi,
  AreaClient<"announcements">
>()("fridgedoor/AnnouncementsApi") {
  static readonly layer = Layer.effect(this, areaClient("announcements"));
}

/** Kitchen timers. */
export class KitchenTimersApi extends Context.Service<
  KitchenTimersApi,
  AreaClient<"kitchenTimers">
>()("fridgedoor/KitchenTimersApi") {
  static readonly layer = Layer.effect(this, areaClient("kitchenTimers"));
}

/** Display preferences, night schedules, appearance and Today layouts. */
export class DisplaysApi extends Context.Service<DisplaysApi, AreaClient<"displays">>()(
  "fridgedoor/DisplaysApi",
) {
  static readonly layer = Layer.effect(this, areaClient("displays"));
}

/** Per-display reminder settings, inbox and actions. */
export class RemindersApi extends Context.Service<RemindersApi, AreaClient<"reminders">>()(
  "fridgedoor/RemindersApi",
) {
  static readonly layer = Layer.effect(this, areaClient("reminders"));
}

/** Household weather settings and readings. */
export class WeatherApi extends Context.Service<WeatherApi, AreaClient<"weather">>()(
  "fridgedoor/WeatherApi",
) {
  static readonly layer = Layer.effect(this, areaClient("weather"));
}
