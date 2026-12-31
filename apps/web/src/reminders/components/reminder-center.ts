import { GetReminderSettings } from "../queries/get-reminder-settings.ts";
import { reminderRead } from "../queries/reminder-read.ts";
import { TimeZone } from "@fridgedoor/calendar/model";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Reminder, type ReminderSettings } from "@fridgedoor/domain/reminders";
import { Clock, Effect, Layer, Option, Schedule, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { RemindersApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { ReminderWakeMessage, ReminderWakeOwner } from "#components/app-shell/reminder-wake";
import { ReminderInbox } from "./reminder-inbox.ts";
import { GuardReminderPress } from "./reminder-press.ts";

const Message = UiSchema.TaggedEnum({
  ReceivedChange: {},
  ObservedVisibility: { visible: Schema.Boolean },
  FoundWakeReminders: {
    coveredSince: Schema.Finite,
    items: Schema.Array(Reminder),
    at: Schema.Finite,
  },
  ObservedItems: { items: Schema.Array(Reminder), at: Schema.Finite },
});

const watchWakeReminders = ([id, timeZone, coveredSince]: readonly [string, string, number]) =>
  Stream.unwrap(
    Effect.map(RemindersApi, (api) => {
      const read = Effect.gen(function* () {
        const inbox = yield* Effect.option(
          reminderRead(
            api.reminders.list({ params: { id }, query: { timeZone, wakeOnly: "true" } }),
          ),
        );

        const now = yield* Clock.currentTimeMillis;

        const items = Option.isNone(inbox)
          ? []
          : inbox.value.items.filter((item) => {
              if (!item.allowedDuringQuietHours) return false;

              if (item.expiresAt !== null)
                return Temporal.Instant.from(item.expiresAt).epochMilliseconds > now;

              if (item.appearedAt === null) return false;

              const appeared = Temporal.Instant.from(item.appearedAt).epochMilliseconds;

              return appeared > coveredSince && appeared <= now;
            });

        return Message.FoundWakeReminders({ coveredSince, items, at: now });
      });

      return Stream.fromEffectSchedule(read, Schedule.spaced("20 seconds")).pipe(
        Stream.filter(({ items }) => items.length > 0),
      );
    }),
  );

const Seen = Schema.Record(Schema.String, Schema.Finite);

function remember(seen: typeof Seen.Type, items: ReadonlyArray<typeof Reminder.Type>, at: number) {
  const live = Object.fromEntries(Object.entries(seen).filter(([, expires]) => expires > at));

  for (const item of items) {
    if (item.expiresAt === null) continue;

    const expiry = Temporal.Instant.from(item.expiresAt).epochMilliseconds;

    if (expiry > at) live[appearanceKey(item)] = expiry;
  }

  return live;
}

function appearanceKey({ reminderId, version }: typeof Reminder.Type) {
  return JSON.stringify([reminderId, version]);
}

function possiblyAllowed(settings: typeof ReminderSettings.Type | null) {
  return (
    settings?.enabled === true &&
    (settings.eventLeadMinutes !== null ||
      settings.departures ||
      (settings.chores && settings.quietHours !== null && settings.quietExceptions.chore))
  );
}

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
    coveredSince: Schema.NullOr(Schema.Finite),
    wall: Schema.Boolean,
  }),
  model: Schema.Struct({
    visible: Schema.Boolean,
    seen: Seen,
    wakeThrough: Schema.NullOr(Schema.Finite),
  }),
  reads: { wake: { owner: ReminderWakeOwner, optional: true } },
  message: Message,
  restore: false,
  queries: { settings: { query: GetReminderSettings, args: ({ props: { id } }) => ({ id }) } },
}).make({
  init: () => ({ visible: false, seen: {}, wakeThrough: null }),
  update: {
    ReceivedChange: ($) => $.run(RefreshSettings.make({ id: $.props.id }).pipe(Command.asNoop)),
    ObservedVisibility: ($, { visible }) => {
      const next = $.evolve({ visible });

      return visible
        ? next.run(RefreshSettings.make({ id: $.props.id }).pipe(Command.asNoop))
        : next;
    },
    ObservedItems: ($, { items, at }) => $.evolve({ seen: remember($.model.seen, items, at) }),
    FoundWakeReminders: ($, { coveredSince, items, at }) => {
      if (
        !$.model.visible ||
        $.props.coveredSince !== coveredSince ||
        !possiblyAllowed(AsyncResult.getOrElse($.queries.settings, () => null))
      )
        return $.model;

      const seen = remember($.model.seen, [], at);
      const through = $.model.wakeThrough;

      const next = items.filter((item) =>
        item.expiresAt !== null
          ? !Object.hasOwn(seen, appearanceKey(item))
          : item.appearedAt !== null &&
            (through === null ||
              Temporal.Instant.from(item.appearedAt).epochMilliseconds > through),
      );

      return next.length === 0
        ? $.evolve({ seen })
        : $.send(ReminderWakeOwner, ReminderWakeMessage.WokeForReminder({ coveredSince })).evolve({
            seen: remember(seen, next, at),
            wakeThrough: at,
          });
    },
  },
  subscriptions: ({ model, props, queries }) => [
    Subscription.make(
      "reminder-settings-changed",
      Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedChange())),
    ),
    HtmlSubscription.onVisibility((visible) => Message.ObservedVisibility({ visible })),
    model.visible &&
      props.coveredSince !== null &&
      possiblyAllowed(AsyncResult.getOrElse(queries.settings, () => null)) &&
      Subscription.make(
        "wake-reminders",
        [props.id, props.timeZone, props.coveredSince],
        watchWakeReminders,
      ),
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
          onEmit: { ObservedItems: ({ items, at }) => Message.ObservedItems({ items, at }) },
        }),
      );
  },
});

export const ReminderCenter = ReminderCenterNoDeps.pipe(
  Component.provide(
    GetReminderSettings.layer.pipe(
      Layer.provideMerge(RemindersApi.layer),
      Layer.merge(HouseholdChanges.layer),
    ),
  ),
);
