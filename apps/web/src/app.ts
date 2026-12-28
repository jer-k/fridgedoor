import { ReadOutageOwner } from "#components/read-outage-notice";
import { Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Schema } from "effect";
import { AppShell } from "./shell/app-shell.ts";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Button } from "#components/ui/button";
import { PageHeader } from "#components/ui/page-header";
import { CalendarPage } from "./pages/calendar.ts";
import {
  DisplayAppearanceScope,
  displayAppearanceScopeLayer,
} from "./display/display-appearance-scope.ts";
import { DisplayClient } from "./display/display-preferences.ts";
import { DisplayScreensaverClient } from "./display/display-screensaver.ts";
import { WallAccess } from "./photos/wall-access.ts";
import { PrivatePhotoCapability } from "./display/private-photo-access.ts";
import {
  HouseholdTimeZoneScope,
  householdTimeZoneScopeLayer,
} from "./household/household-time-zone-scope.ts";
import { HomePage } from "./pages/home.ts";
import { ListsPage } from "./pages/lists.ts";
import { MealsPage } from "./pages/meals.ts";
import { AdminPage } from "./pages/admin.ts";
import { SettingsPage } from "./pages/settings.ts";
import { TasksPage } from "./pages/tasks.ts";
import { TodayPage } from "./pages/today.ts";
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
