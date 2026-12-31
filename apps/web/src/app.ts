import { ReadOutageOwner } from "#components/read-outage-notice";
import { Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Schema } from "effect";
import { AppShell } from "#components/app-shell/app-shell";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Button } from "#components/ui/button";
import { PageHeader } from "#components/ui/page-header";
import { CalendarPage } from "#pages/calendar";
import {
  DisplayAppearanceScope,
  displayAppearanceScopeLayer,
} from "#displays/components/display-appearance-scope";
import { DisplayClient } from "#displays/services/display-preferences";
import { DisplayScreensaverClient } from "#displays/services/display-screensaver";
import { WallAccess } from "#photos/services/wall-access";
import { PrivatePhotoCapability } from "#displays/services/private-photo-access";
import {
  HouseholdTimeZoneScope,
  householdTimeZoneScopeLayer,
} from "#household/components/household-time-zone-scope";
import { HomePage } from "#pages/home";
import { ListsPage } from "#pages/lists";
import { MealsPage } from "#pages/meals";
import { AdminPage } from "#pages/admin";
import { SettingsPage } from "#pages/settings";
import { TasksPage } from "#pages/tasks";
import { TodayPage } from "#pages/today";
import { AppRoute } from "./routes.ts";

export const AppMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ route: AppRoute }),
  message: AppMessage,
})
  .make({
    init: ({ props }) => ({ route: props.route }),
    update: { ChangedRoute: ($, { route }) => $.evolve({ route }) },
    subscriptions: ({ model }) => [
      Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    ],
    view: (h, { route }) =>
      DisplayAppearanceScope(h, {
        view: ({ id, appearance, unavailable }) =>
          HouseholdTimeZoneScope(h, {
            view: ({ timeZone, state, retry }) => {
              const needsTimeZone =
                AppRoute.guards.Today(route) ||
                AppRoute.guards.Calendar(route) ||
                AppRoute.guards.Tasks(route) ||
                AppRoute.guards.Meals(route);

              const showFeedback = needsTimeZone && (timeZone === null || state.failed);

              const retryButton = Button(h, {
                label: "Try again",
                accessibleLabel: "Try again to load the household time zone",
                part: retry,
              });

              const feedback = h.div
                .class("household-time-zone-banner")
                .attr("hidden", showFeedback ? undefined : "")
                .children(
                  showFeedback &&
                    Stack(h, {
                      children: [
                        Text(h, {
                          element: h.p.attr("role", "status"),
                          children: [
                            state.failed
                              ? timeZone === null
                                ? "Couldn’t load the household time zone."
                                : `Couldn’t refresh the household time zone. Showing dates in ${timeZone}.`
                              : "Loading household time zone…",
                          ],
                        }),
                        state.failed && Row(h, { children: [retryButton] }),
                      ],
                    }),
                );

              const zoneReview =
                state.saved === null
                  ? undefined
                  : { version: state.saved.version, confirmed: !state.waiting && !state.failed };

              const content = AppRoute.match(route, {
                Home: (route) => HomePage(h, { key: AppRoute.print(route), props: { route } }),
                Today: (route) =>
                  timeZone !== null && TodayPage(h, { props: { route, timeZone, zoneReview } }),
                Calendar: (route) =>
                  timeZone !== null && CalendarPage(h, { props: { route, timeZone, zoneReview } }),
                Tasks: (route) =>
                  timeZone !== null && TasksPage(h, { props: { route, timeZone, zoneReview } }),
                Lists: (route) => ListsPage(h, { props: { route } }),
                Meals: (route) => timeZone !== null && MealsPage(h, { props: { route, timeZone } }),
                Admin: (route) =>
                  AdminPage(h, {
                    props: {
                      wall: route.search.density === "wall",
                      boardView: route.search.view,
                      householdTimeZone: state,
                    },
                  }),
                Settings: (route) =>
                  SettingsPage(h, {
                    props: {
                      wall: route.search.density === "wall",
                      boardView: route.search.view,
                      displayId: id,
                      appearanceUnavailable: unavailable,
                      appearance,
                      timeZone,
                      householdTimeZone: state,
                    },
                  }),
                NotFound: () =>
                  h.section
                    .class("page-not-found")
                    .children(
                      PageHeader(h, { title: "Page not found" }),
                      h.a.attr("href", AppRoute.Tasks.href()).children("Open tasks"),
                    ),
              });

              return ReadOutageOwner(h, {
                view: ({ outage }) =>
                  AppShell(h, {
                    props: {
                      route,
                      appearance,
                      displayId: id,
                      deviceTimeZone: state.deviceTimeZone,
                      outage,
                      monitorOutages: true,
                      ...(timeZone !== null && { outageTimeZone: timeZone }),
                    },
                    slots: { content: [feedback, content] },
                  }),
              });
            },
          }),
      }),
  })
  .pipe(Component.provide([displayAppearanceScopeLayer, householdTimeZoneScopeLayer]));

export const App = AppNoDeps.pipe(
  Component.provide([
    DisplayClient.layer,
    DisplayScreensaverClient.layer,
    PrivatePhotoCapability.layer,
    WallAccess.layer,
  ]),
);
