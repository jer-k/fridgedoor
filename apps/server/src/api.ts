import { PhotoLibraryHandlers, WallPhotosHandlers } from "./photos/api.ts";
import { PhotoLibraryStore } from "./photos/store.ts";
import { PhotoGateLive } from "./photos/access.ts";
import type { CalendarStore } from "@fridgedoor/calendar/sql";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Layer } from "effect";
import { HttpServer, type HttpClient } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import type { SqlClient } from "effect/sql";
import { AdminConfiguration, AdminGateLive, PairingGateLive } from "./admin/access.ts";
import { AdminHandlers } from "./admin/api.ts";
import { AdminStore } from "./admin/store.ts";
import { AllowancesHandlers } from "./allowances/api.ts";
import { AllowancesStore } from "./allowances/store.ts";
import { AnnouncementsHandlers } from "./announcements/api.ts";
import { AnnouncementStore } from "./announcements/store.ts";
import { CalendarsHandlers, EventsHandlers } from "./calendars/api.ts";
import { HouseholdCalendarStore } from "./calendars/store.ts";
import { CalendarService } from "./calendars/service.ts";
import { ChangesHandlers } from "./changes/api.ts";
import type { HouseholdChanges } from "./changes/household-changes.ts";
import { CountdownsHandlers } from "./countdowns/api.ts";
import { CountdownStore } from "./countdowns/store.ts";
import type { CalendarNamespace } from "./database.ts";
import { DeparturePreparationHandlers } from "./departure-preparation/api.ts";
import {
  DeparturePreparationStore,
  PreparationLinksFollowReorders,
} from "./departure-preparation/store.ts";
import { DinnersHandlers, MealsHandlers } from "./dinners/api.ts";
import { WeekGroceriesService } from "./dinners/groceries-service.ts";
import { WeekGroceriesStore } from "./dinners/groceries-store.ts";
import { DinnerStore } from "./dinners/store.ts";
import { DisplayPairingHandlers, NamedDisplaysHandlers } from "./displays/pairing-api.ts";
import { DisplayPairingStore } from "./displays/pairing-store.ts";
import { DisplaysHandlers } from "./displays/api.ts";
import { DisplayAppearanceStore } from "./displays/appearance.ts";
import { NightScheduleStore } from "./displays/night-schedules.ts";
import { DisplayScreensaverStore } from "./displays/screensaver.ts";
import { DisplayStore } from "./displays/store.ts";
import { TodayLayoutStore } from "./displays/today-layouts.ts";
import { CalDavHandlers, GoogleHandlers, IcsFeedAliasesHandlers } from "./feeds/api.ts";
import { CalDavCalendars } from "./feeds/caldav-calendars.ts";
import type { IcsFeedPolicy } from "./feeds/feed-policy.ts";
import { GoogleCalendars } from "./feeds/google-calendars.ts";
import { IcsSubscriptions } from "./feeds/ics-subscriptions.ts";
import type { SyncScheduler } from "./feeds/sync-scheduler.ts";
import { HouseholdTimeZoneHandlers } from "./household-time-zone/api.ts";
import { HouseholdTimeZoneStore } from "./household-time-zone/store.ts";
import { KitchenTimersHandlers } from "./kitchen-timers/api.ts";
import { KitchenTimerStore } from "./kitchen-timers/store.ts";
import { ListsHandlers, ListTemplatesHandlers } from "./lists/api.ts";
import { ListStore } from "./lists/store.ts";
import { MembersHandlers } from "./members/api.ts";
import { MemberStore } from "./members/store.ts";
import { RemindersHandlers } from "./reminders/api.ts";
import { ReminderService } from "./reminders/service.ts";
import { ReminderStore } from "./reminders/store.ts";
import { RewardsHandlers } from "./rewards/api.ts";
import { RewardsStore } from "./rewards/store.ts";
import { SystemHandlers } from "./system/api.ts";
import { TaskRecognitionHandlers, TasksHandlers, TaskViewsHandlers } from "./tasks/api.ts";
import { TaskStore } from "./tasks/store.ts";
import { TravelService } from "./travel/service.ts";
import { WeatherHandlers } from "./weather/api.ts";
import { WeatherProvider } from "./weather/provider.ts";
import { WeatherService } from "./weather/service.ts";

const routes = HttpApiBuilder.layer(FridgedoorApi).pipe(
  Layer.provide([
    SystemHandlers,
    AdminHandlers,
    ChangesHandlers,
    CalendarsHandlers,
    IcsFeedAliasesHandlers,
    EventsHandlers,
    DeparturePreparationHandlers,
    MembersHandlers,
    HouseholdTimeZoneHandlers,
    GoogleHandlers,
    CalDavHandlers,
    TasksHandlers,
    TaskViewsHandlers,
    TaskRecognitionHandlers,
    RewardsHandlers,
    RemindersHandlers,
    AllowancesHandlers,
    ListsHandlers,
    ListTemplatesHandlers,
    DinnersHandlers,
    MealsHandlers,
    DisplaysHandlers,
    PhotoLibraryHandlers,
    WallPhotosHandlers,
    DisplayPairingHandlers,
    NamedDisplaysHandlers,
    CountdownsHandlers,
    WeatherHandlers,
    KitchenTimersHandlers,
    AnnouncementsHandlers,
    HttpServer.layerServices,
  ]),
  Layer.provide([
    PhotoGateLive,
    PhotoLibraryStore.layer,
    PairingGateLive,
    DisplayPairingStore.layer,
    AdminGateLive,
    AdminStore.layer,
    CalendarService.layer,
    ReminderService.layer,
  ]),
  Layer.provide(ReminderStore.layer),
  Layer.provide([IcsSubscriptions.layer, GoogleCalendars.layer, CalDavCalendars.layer]),
  Layer.provide(DeparturePreparationStore.layer),
  Layer.provide([HouseholdCalendarStore.apiLayer, MemberStore.layer]),
  Layer.provide(TravelService.layer),
  Layer.provide(TaskStore.layer),
  Layer.provide(PreparationLinksFollowReorders),
  Layer.provide(WeekGroceriesService.layer),
  Layer.provide(WeekGroceriesStore.layer),
  Layer.provide(ListStore.layer),
  Layer.provide(DinnerStore.layer),
  Layer.provide([
    DisplayStore.layer,
    NightScheduleStore.layer,
    TodayLayoutStore.layer,
    DisplayAppearanceStore.layer,
    DisplayScreensaverStore.layer,
  ]),
  Layer.provide(CountdownStore.layer),
  Layer.provide(WeatherService.layer),
  Layer.provide(KitchenTimerStore.layer),
  Layer.provide(AnnouncementStore.layer),
  Layer.provide(HouseholdTimeZoneStore.layer),
  Layer.provide([RewardsStore.layer, AllowancesStore.layer]),
);

type ApiPlatform =
  | SqlClient.SqlClient
  | CalendarStore
  | HouseholdChanges
  | CalendarNamespace
  | HttpClient.HttpClient
  | IcsFeedPolicy
  | SyncScheduler;

export function apiLayer<A extends ApiPlatform, E, R, WE = never, WR = never>(
  platform: Layer.Layer<A, E, R>,
  weatherProvider: Layer.Layer<WeatherProvider, WE, WR> = WeatherProvider.disabled,
  admin = AdminConfiguration.layer,
) {
  return routes.pipe(
    Layer.provide(admin),
    Layer.provide(weatherProvider),
    Layer.provideMerge(platform),
  );
}
