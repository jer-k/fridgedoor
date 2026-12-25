import { PhotoLibraryGroup, WallPhotosGroup } from "./photos.ts";
import { HttpApi } from "effect/http-api";
import { AdminGroup } from "./admin.ts";
import { AllowancesGroup } from "./allowances.ts";
import { AnnouncementsGroup } from "./announcements.ts";
import { CalDavGroup } from "./caldav.ts";
import { CalendarsGroup, EventsGroup } from "./calendar.ts";
import { ChangesGroup } from "./changes.ts";
import { CountdownsGroup } from "./countdowns.ts";
import { DeparturePreparationGroup } from "./departure-preparation.ts";
import { DinnersGroup, MealsGroup } from "./dinners.ts";
import { DisplayPairingGroup, NamedDisplaysGroup } from "./display-pairing.ts";
import { DisplaysGroup } from "./displays.ts";
import { GoogleGroup } from "./google.ts";
import { SystemGroup } from "./health.ts";
import { HouseholdTimeZoneGroup } from "./household-time-zone.ts";
import { IcsFeedAliasesGroup } from "./ics-feed-aliases.ts";
import { KitchenTimersGroup } from "./kitchen-timers.ts";
import { ListsGroup, ListTemplatesGroup } from "./lists.ts";
import { MembersGroup } from "./members.ts";
import { RemindersGroup } from "./reminders.ts";
import { RewardsGroup } from "./rewards.ts";
import { TaskRecognitionGroup } from "./task-recognition.ts";
import { TasksGroup, TaskViewsGroup } from "./tasks.ts";
import { WeatherGroup } from "./weather.ts";

/** Shared HTTP contract for the household server and its clients. */
export class FridgedoorApi extends HttpApi.make("fridgedoor").add(
  SystemGroup,
  AdminGroup,
  ChangesGroup,
  MembersGroup,
  HouseholdTimeZoneGroup,
  CalendarsGroup,
  IcsFeedAliasesGroup,
  EventsGroup,
  DeparturePreparationGroup,
  GoogleGroup,
  CalDavGroup,
  TasksGroup,
  TaskViewsGroup,
  TaskRecognitionGroup,
  RewardsGroup,
  AllowancesGroup,
  ListsGroup,
  ListTemplatesGroup,
  DinnersGroup,
  MealsGroup,
  DisplaysGroup,
  PhotoLibraryGroup,
  WallPhotosGroup,
  DisplayPairingGroup,
  NamedDisplaysGroup,
  RemindersGroup,
  CountdownsGroup,
  WeatherGroup,
  KitchenTimersGroup,
  AnnouncementsGroup,
) {}
