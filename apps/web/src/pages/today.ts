import { Card } from "#components/ui/card";
import { Button } from "#components/ui/button";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Row } from "#components/ui/row";
import { Text } from "#components/ui/text";
import { readWaiting } from "#api/queries/retry-failed-read";
import { ZoneReview } from "#domain/household/zone-review";
import { GetTodayLayout } from "#displays/queries/get-today-layout";
import type { TodayLayout } from "@fridgedoor/domain/displays";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { TodayAnnouncements } from "#announcements/components/today-announcements";
import {
  DisplayClient,
  DisplayReadFailed,
  readDisplayId,
} from "#displays/services/display-preferences";
import { TodayLayoutEditor } from "#displays/components/today-layout-editor";
import { KitchenTimers } from "#kitchen-timers/components/kitchen-timers";
import { RewardsProgress } from "#rewards/components/rewards-progress";
import { AppRoute } from "#routes";
import { TodayDashboard, TodayFilterEvents } from "#today/components/today-dashboard";

const TodayRoute = AppRoute.subset(["Today"]);

const isTodayRoute = Schema.is(TodayRoute);

const Message = UiSchema.TaggedEnum({
  PickedMember: { memberId: TodayFilterEvents.cases.PickedMember.fields.memberId },
  UnavailableMember: { memberId: Id },
  ChangedVisibility: { visible: Schema.Boolean },
  ReceivedLayoutChange: {},
});

const RefreshLayout = Command.make("today/RefreshLayout", {}, () => GetTodayLayout.invalidate());

const announcementsDialogId = "today-announcements-dialog";

const customizeId = "today-customize";

const headingId = "today-heading";

const timersDialogId = "today-kitchen-timers-dialog";

function currentLayout(
  result: AsyncResult.AsyncResult<typeof TodayLayout.Type, DisplayReadFailed>,
) {
  const layout = Option.getOrNull(AsyncResult.value(result));

  return layout?.id === readDisplayId() ? layout : null;
}

function widgetVisibility(layout: ReturnType<typeof currentLayout>, loading: boolean) {
  const widgets = layout?.customized ? layout.widgets : undefined;

  return {
    widgets,
    timersHidden:
      loading || widgets?.some(({ id, visible }) => id === "kitchen-timers" && !visible) === true,
    announcementsHidden:
      loading || widgets?.some(({ id, visible }) => id === "announcements" && !visible) === true,
  };
}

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

export const TodayPageNoDeps = Html.component({
  name: "TodayPage",
  props: Schema.Struct({
    route: TodayRoute,
    timeZone: Schema.String,
    zoneReview: Schema.optional(ZoneReview),
  }),
  model: Schema.Struct({
    locale: Schema.String,
    visible: Schema.NullOr(Schema.Boolean),
  }),
  message: Message,
  queries: { layout: { query: GetTodayLayout, args: () => ({}) } },
  children: ($) => {
    const result = $.queries.layout;
    const layout = currentLayout(result);

    const { timersHidden, announcementsHidden } = widgetVisibility(
      layout,
      layout === null && !AsyncResult.isFailure(result),
    );

    return {
      kitchenTimers: Component.child(KitchenTimers, {
        key: "kitchen-timers",
        props: { alertsOnly: timersHidden, dialogId: timersDialogId, fallbackFocusId: headingId },
      }),
      announcements: Component.child(TodayAnnouncements, {
        key: "announcements",
        props: {
          hidden: announcementsHidden,
          dialogId: announcementsDialogId,
          fallbackFocusId: customizeId,
        },
      }),
    };
  },
}).make({
  init: () => {
    const { locale } = Intl.DateTimeFormat().resolvedOptions();

    return { locale, visible: null };
  },
  update: {
    ChangedVisibility: ($, { visible }) => {
      const changed = $.evolve({ visible });

      return visible && $.model.visible === false
        ? changed.run(RefreshLayout.make().pipe(Command.asNoop))
        : changed;
    },
    ReceivedLayoutChange: ($) => $.run(RefreshLayout.make().pipe(Command.asNoop)),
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
  subscriptions: ({ model }) => [
    HtmlSubscription.onVisibility((visible) => Message.ChangedVisibility({ visible })),
    model.visible &&
      Subscription.make(
        "today-layout-changes",
        Stream.unwrap(Effect.map(DisplayClient, (client) => client.changes)).pipe(
          Stream.as(Message.ReceivedLayoutChange()),
        ),
      ),
  ],
  head: () => [Head.title("Today · fridgedoor")],
  view: (h, { locale }) => {
    const { view, density, member } = h.props.route.search;
    const result = h.queries.layout;
    const layout = currentLayout(result);
    const failed = AsyncResult.isFailure(result);
    const loading = layout === null && !failed;
    const { widgets } = widgetVisibility(layout, loading);

    const editableLayout: typeof result =
      layout !== null
        ? result
        : failed
          ? AsyncResult.failure(result.cause, { waiting: result.waiting })
          : AsyncResult.initial(true);

    const kitchenTimers = h.children.kitchenTimers();
    const announcements = h.children.announcements();

    const layoutFeedback =
      (loading || failed) &&
      Card(h, {
        children: [
          Row(h, {
            grow: "first",
            gap: "small",
            children: [
              Text(h, {
                element: h.p.attr("role", "status"),
                tone: "muted",
                children: [
                  loading ? "Loading Today layout…" : "Couldn’t load this display’s layout.",
                ],
              }),
              failed &&
                Button(h, {
                  iconOnly: true,
                  label: "Retry layout",
                  icon: refreshCw,
                  disabled: readWaiting(result),
                  onPress: Message.ReceivedLayoutChange(),
                }),
            ],
          }),
        ],
      });

    return TodayDashboard(h, {
      slots: {
        kitchenTimers,
        announcements,
        rewardsProgress: widgets?.some(({ id, visible }) => id === "rewards-progress" && visible)
          ? RewardsProgress(h, {
              key: JSON.stringify(member ?? null),
              props: { memberId: member ?? null, mode: "today", density },
            })
          : null,
        layoutEditor: TodayLayoutEditor(h, {
          props: {
            layout: editableLayout,
            triggerId: customizeId,
          },
        }),
        layoutFeedback,
      },
      props: {
        timeZone: h.props.timeZone,
        zoneReview: h.props.zoneReview,
        locale,
        density,
        memberId: member,
        widgets,
        loadingLayout: loading,
        headingId,
        showAnnouncements: true,
        showKitchenTimers: true,
        showLayoutEditor: true,
        taskViewId: view,
        taskBoardHref: AppRoute.Tasks.href({ search: { view, density } }),
      },
      onEmit: {
        PickedMember: Message.PickedMember,
        UnavailableMember: Message.UnavailableMember,
      },
    });
  },
});

export const TodayPage = TodayPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ClearUnavailableMember.layer,
      GetTodayLayout.layer.pipe(Layer.provideMerge(DisplayClient.layer)),
    ),
  ),
);
