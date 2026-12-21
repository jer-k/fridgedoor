import { GetReminderSettings } from "#queries/get-reminder-settings";
import { TimeZone } from "@fridgedoor/calendar/model";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { RemindersApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { ReminderInbox } from "./reminder-inbox.ts";
import { GuardReminderPress } from "./reminder-press.ts";

const Message = UiSchema.TaggedEnum({ ReceivedChange: {} });

const RefreshSettings = Command.make(
  "reminders/RefreshDisplaySettings",
  { args: { id: DisplayId } },
  ({ id }) => GetReminderSettings.invalidate({ id }),
);

export const ReminderCenterNoDeps = Html.component({
  name: "ReminderCenter",
  props: Schema.Struct({
    id: DisplayId,
    timeZone: TimeZone,
    paused: Schema.Boolean,
    wall: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: Message,
  restore: false,
  queries: { settings: { query: GetReminderSettings, args: ({ props: { id } }) => ({ id }) } },
}).make({
  init: () => ({}),
  update: {
    ReceivedChange: ($) => $.run(RefreshSettings.make({ id: $.props.id }).pipe(Command.asNoop)),
  },
  subscriptions: () => [
    Subscription.make(
      "reminder-settings-changed",
      Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedChange())),
    ),
    HtmlSubscription.onVisibility((visible) => (visible ? Message.ReceivedChange() : undefined)),
  ],
  view: (h) => {
    const settings = AsyncResult.getOrElse(h.queries.settings, () => null);
    const { id, timeZone, paused, wall } = h.props;

    return h.div
      .class("reminder-center")
      .onMount(GuardReminderPress({}))
      .children(
        ReminderInbox(h, {
          key: timeZone,
          props: { id, timeZone, wall, active: !paused && settings?.enabled === true },
        }),
      );
  },
});

export const ReminderCenter = ReminderCenterNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetReminderSettings.layer.pipe(Layer.provide(RemindersApi.layer)),
      HouseholdChanges.layer,
    ),
  ),
);
