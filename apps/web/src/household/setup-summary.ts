import { KeepPanelFocus } from "#components/keep-panel-focus";
import { ListCalendars } from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { Effect, Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "../components/ui/button.ts";
import { Card } from "../components/ui/card.ts";
import { LinkButton } from "../components/ui/link-button.ts";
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
      h.li(
        h.button
          .class("editor-button setup-choice")
          .attr("type", "button")
          .on("click", Message.ChoseStep({ step }))
          .children(
            h.strong(title),
            h.span(
              step === "zone"
                ? status.split(/(?<=[/_])/u).flatMap((part, index) => [index > 0 && h.wbr, part])
                : status,
            ),
            drafts.includes(step) && h.span("Unsaved changes"),
          ),
      );

    const note = h.p
      .class("settings-card-note")
      .children(
        "Choose any step. Save changes in each step to keep them when you leave or reload. You can skip steps and come back later.",
      );

    const steps = h.ol.children(
      row("name", "Household name", name ?? "Not named yet"),
      row("zone", "Time zone", zoneLabel),
      row("members", "Family members", countLabel(members, "member")),
      row("calendars", "Calendars", countLabel(calendars, "calendar")),
    );

    const retry = Button(h, {
      key: "retry",
      label: "Retry lists",
      onPress: Message.RequestedRefresh(),
    });

    const close = Button(h, {
      key: "close",
      label: "Close guide",
      onPress: Message.ClosedGuide(),
    });

    const finish = LinkButton(h, {
      key: "finish",
      label: "Finish and open Today",
      variant: "primary",
      href: AppRoute.Today.href({
        search: { view: boardView, density: wall ? "wall" : undefined },
      }),
    });

    const card = Card(h, {
      children: [
        note,
        steps,
        failed && h.div.key("retry").class("admin-actions").children(h.div.children(retry)),
        drafts.length > 0 &&
          h.p
            .key("drafts")
            .class("settings-card-note")
            .attr("role", "status")
            .children("Save or discard unsaved changes before finishing."),
        h.div
          .key("actions")
          .class("admin-actions")
          .children(
            !drafts.includes("calendars") && h.div.key("close").children(close),
            drafts.length === 0 && h.div.key("finish").children(finish),
          ),
      ],
    });

    return h.section
      .class("settings-card setup-summary")
      .attr("aria-label", "Setup overview")
      .attr("tabindex", "-1")
      .onMount(KeepPanelFocus({ controls: failed ? ["retry"] : [] }))
      .children(card);
  },
});

export const SetupSummary = SetupSummaryNoDeps.pipe(
  Component.provide(
    Layer.merge(ListMembers.layer, ListCalendars.layer).pipe(
      Layer.provide([MembersApi.layer, CalendarApi.layer]),
    ),
  ),
);
