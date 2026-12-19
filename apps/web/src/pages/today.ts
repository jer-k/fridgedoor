import { Id } from "@fridgedoor/domain/shared";
import { Effect, Schema } from "effect";
import { Command, Component, Head, Router } from "effect/ui";
import { Html } from "effect/ui/html";
import { TodayAnnouncements } from "../announcements/today-announcements.ts";
import { KitchenTimers } from "../kitchen-timers/kitchen-timers.ts";
import { AppRoute } from "../routes.ts";
import { TodayDashboard, TodayFilterEvents } from "../today/today-dashboard.ts";

const TodayRoute = AppRoute.subset(["Today"]);

const isTodayRoute = Schema.is(TodayRoute);

class ClearUnavailableMember extends Command.Service<ClearUnavailableMember>()(
  "today/ClearUnavailableMember",
  { args: { memberId: Id } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Router.Router,
      (router) =>
        ({ memberId }) =>
          Effect.suspend(() => {
            const route = router.location().route;

            return isTodayRoute(route) && route.search.member === memberId
              ? router.patchSearch(route, { member: undefined }).pipe(Effect.asVoid)
              : Effect.void;
          }),
    ),
  );
}

export const TodayPage = Html.component({
  name: "TodayPage",
  props: Schema.Struct({ route: TodayRoute }),
  model: Schema.Struct({ timeZone: Schema.String, locale: Schema.String }),
  message: TodayFilterEvents,
})
  .make({
    init: () => {
      const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();

      return { timeZone, locale };
    },
    update: {
      PickedMember: ($, { memberId }) =>
        $.run(
          Router.patchSearch(
            AppRoute,
            $.props.route,
            { member: memberId ?? undefined },
            { history: "push" },
          ).pipe(Command.asNoop),
        ),
      UnavailableMember: ($, { memberId }) => $.run(ClearUnavailableMember.make({ memberId })),
    },
    head: () => [Head.title("Today · fridgedoor")],
    view: (h, { timeZone, locale }) => {
      const { view, density, member } = h.props.route.search;

      return TodayDashboard(h, {
        slots: {
          kitchenTimers: KitchenTimers(h, { key: "kitchen-timers" }),
          announcements: TodayAnnouncements(h, { key: "announcements" }),
        },
        props: {
          timeZone,
          locale,
          density,
          memberId: member,
          showAnnouncements: true,
          showKitchenTimers: true,
          taskViewId: view,
          taskBoardHref: AppRoute.Tasks.href({ search: { view, density } }),
        },
        onEmit: {
          PickedMember: TodayFilterEvents.PickedMember,
          UnavailableMember: TodayFilterEvents.UnavailableMember,
        },
      });
    },
  })
  .pipe(Component.provide(ClearUnavailableMember.layer));
