import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Button } from "#components/ui/button";
import { Icon } from "#components/ui/icon";
import { IconButton } from "#components/ui/icon-button";
import { chevronRight } from "#components/ui/icons/chevron-right";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { LinkButton } from "#components/ui/link-button";
import { List, ListRow } from "#components/ui/list-row";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { ListCalendars } from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { Effect, Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { AppRoute } from "../routes.ts";
import { CalendarApi, MembersApi } from "../services/api.ts";
import { HouseholdTimeZoneState } from "./household-time-zone-scope.ts";
import { SetupStep } from "./setup-progress.ts";

const Events = UiSchema.TaggedEnum({
  ChoseStep: { step: SetupStep },
  ClosedGuide: {},
});

const Message = UiSchema.TaggedEnum({
  ChoseStep: { step: SetupStep },
  ClosedGuide: {},
  RequestedRefresh: {},
});

const refresh = Command.make("setup/RefreshSummary", {}, () =>
  ListMembers.invalidate().pipe(Effect.andThen(ListCalendars.invalidate())),
);

function countLabel(
  result: AsyncResult.AsyncResult<ReadonlyArray<unknown>, unknown>,
  label: string,
) {
  if (AsyncResult.isFailure(result)) return "Couldn’t load";

  if (AsyncResult.isInitial(result)) return "Checking…";
  const count = result.value.length;

  return count === 0 ? "None yet" : `${count} ${label}${count === 1 ? "" : "s"}`;
}

export const SetupSummaryNoDeps = Html.component({
  name: "SetupSummary",
  props: Schema.Struct({
    name: Schema.NullOr(Schema.String),
    zone: HouseholdTimeZoneState,
    drafts: Schema.Array(SetupStep),
    boardView: Schema.optional(Schema.String),
    wall: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  queries: {
    members: { query: ListMembers, args: () => ({}) },
    calendars: { query: ListCalendars, args: () => ({}) },
  },
}).make({
  init: () => null,
  update: {
    ChoseStep: ($, { step }) => $.emit(Events.ChoseStep({ step })),
    ClosedGuide: ($) => $.emit(Events.ClosedGuide()),
    RequestedRefresh: ($) => $.run(refresh.make().pipe(Command.asNoop)),
  },
  view: (h) => {
    const { name, zone, wall, boardView, drafts } = h.props;
    const { members, calendars } = h.queries;
    const failed = AsyncResult.isFailure(members) || AsyncResult.isFailure(calendars);

    const zoneLabel = zone.failed
      ? "Couldn’t load"
      : zone.saved === null
        ? "Checking…"
        : (zone.saved.timeZone ?? "Each device’s time zone");

    const row = (step: typeof SetupStep.Type, title: string, status: string) =>
      ListRow(h, {
        key: step,
        title,
        detail: drafts.includes(step) ? `${status} · Unsaved changes` : status,
        trailing: Icon(h, { icon: chevronRight }),
        onPress: Message.ChoseStep({ step }),
      });

    const note = Text(h, {
      tone: "muted",
      children: [
        "Choose a step. Save changes before leaving or reloading. You can skip steps and come back later.",
      ],
    });

    const steps = List(h, {
      label: "Setup steps",
      children: [
        row("name", "Household name", name ?? "Not named yet"),
        row("zone", "Time zone", zoneLabel),
        row("members", "Family members", countLabel(members, "member")),
        row("calendars", "Calendars", countLabel(calendars, "calendar")),
      ],
    });

    const retry = IconButton(h, {
      icon: refreshCw,
      key: "retry",
      label: "Try again to load members and calendars",
      onPress: Message.RequestedRefresh(),
    });

    const close = Button(h, {
      key: "close",
      label: "Close",
      accessibleLabel: "Close guide",
      onPress: Message.ClosedGuide(),
    });

    const finish = LinkButton(h, {
      key: "finish",
      label: "Finish",
      accessibleLabel: "Finish and open Today",
      variant: "primary",
      href: AppRoute.Today.href({
        search: { view: boardView, density: wall ? "wall" : undefined },
      }),
    });

    return Stack(h, {
      element: h.section
        .attr("aria-label", "Setup overview")
        .attr("tabindex", "-1")
        .onMount(KeepPanelFocus({ controls: failed ? ["retry"] : [] })),
      gap: "large",
      children: [
        note,
        steps,
        drafts.length > 0 &&
          Text(h, {
            element: h.p.key("drafts").attr("role", "status"),
            children: ["Save or discard unsaved changes before finishing."],
          }),
        Row(h, {
          element: h.div.key("actions"),
          justify: "end",
          children: [
            failed && retry,
            !drafts.includes("calendars") && close,
            drafts.length === 0 && finish,
          ],
        }),
      ],
    });
  },
});

export const SetupSummary = SetupSummaryNoDeps.pipe(
  Component.provide(
    Layer.merge(ListMembers.layer, ListCalendars.layer).pipe(
      Layer.provide([MembersApi.layer, CalendarApi.layer]),
    ),
  ),
);
