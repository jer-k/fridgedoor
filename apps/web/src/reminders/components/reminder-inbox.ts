import { reminderTiming, reminderTimingLabel } from "#domain/reminders/reminder-timing";
import { ListReminders } from "../queries/list-reminders.ts";
import { TimeZone } from "@fridgedoor/calendar/model";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Reminder, ReminderActionWrite } from "@fridgedoor/domain/reminders";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClientError } from "effect/http";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { RemindersApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Heading } from "#components/ui/heading";
import { HiddenText } from "#components/ui/hidden-text";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import "./reminders.css";

const Attempt = Schema.Struct({
  reminderId: Reminder.fields.reminderId,
  payload: ReminderActionWrite,
});

export const ReminderInboxMessage = UiSchema.TaggedEnum({
  ReceivedChange: {},
  LoadedInbox: {},
  PausedInbox: {},
  RefreshedInbox: {},
  FinishedNotice: {},
  ClickedAction: { item: Reminder, action: ReminderActionWrite.fields.action },
  ClickedRetry: {},
  ClickedRefresh: {},
  FinishedAction: {
    retry: Schema.NullOr(Attempt),
    notice: Schema.Literals(["snoozed", "dismissed", "stale", "rejected", "unconfirmed"]),
  },
});

const Message = ReminderInboxMessage;

export const ReminderInboxEvents = UiSchema.TaggedEnum({
  ObservedItems: { items: Schema.Array(Reminder), at: Schema.Finite },
});

const Scope = { id: DisplayId, timeZone: TimeZone };

const ActArgs = {
  ...Scope,
  reminderId: Reminder.fields.reminderId,
  action: ReminderActionWrite.fields.action,
  version: ReminderActionWrite.fields.version,
  operationId: Schema.NullOr(DisplayId),
};

export class ActOnReminder extends Command.Service<ActOnReminder>()("reminders/Act", {
  args: ActArgs,
  success: Message.cases.FinishedAction,
  invalidates: ({ id, timeZone }) => [ListReminders.entry({ id, timeZone })],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      RemindersApi,
      (api) =>
        ({ id, timeZone, reminderId, action, version, operationId }) =>
          Effect.suspend(() => {
            const payload = {
              action,
              version,
              operationId: operationId ?? SecureRandom.uuidV4Unsafe(),
            };

            return api.reminders
              .act({ params: { id, reminderId }, query: { timeZone }, payload })
              .pipe(
                Effect.timeout("2 seconds"),
                Effect.match({
                  onSuccess: () =>
                    Message.FinishedAction({
                      retry: null,
                      notice: action === "snooze" ? "snoozed" : "dismissed",
                    }),
                  onFailure: (error) => {
                    const status = HttpClientError.isHttpClientError(error)
                      ? error.response?.status
                      : undefined;

                    if (Predicate.isTagged("Conflict")(error) || status === 409 || status === 410)
                      return Message.FinishedAction({ retry: null, notice: "stale" });

                    if (
                      status !== undefined &&
                      status >= 400 &&
                      status < 500 &&
                      status !== 408 &&
                      status !== 429
                    )
                      return Message.FinishedAction({ retry: null, notice: "rejected" });

                    return Message.FinishedAction({
                      retry: { reminderId, payload },
                      notice: "unconfirmed",
                    });
                  },
                }),
              );
          }),
    ),
  );
}

export class RefreshReminderInbox extends Command.Service<RefreshReminderInbox>()(
  "reminders/RefreshInbox",
  {
    args: Scope,
    success: Message.cases.RefreshedInbox,
    invalidates: (args) => [ListReminders.entry(args)],
  },
) {
  static readonly layer = this.toLayer(() => Effect.succeed(Message.RefreshedInbox()));
}

const actionKey = (reminderId: string, action: string) => `${reminderId} ${action}`;

const labels = {
  event: "Upcoming event",
  departure: "Time to leave",
  chore: "Chore due",
} as const;

function describeReminders(items: ReadonlyArray<typeof Reminder.Type>, timeZone: string) {
  const timingFor = reminderTiming(timeZone);

  return items.map((item) => {
    const timings = timingFor(item);
    const context = timings.map(reminderTimingLabel).join(". ");
    const name = context === "" ? item.title : `${item.title}. ${context}`;

    return { item, timings, name };
  });
}

function reminderRow(
  h: Html.H<typeof Message.Type>,
  { item, timings, name }: ReturnType<typeof describeReminders>[number],
  position: string | null,
  pending: string | null,
  disabled: boolean,
) {
  const action = (kind: "snooze" | "dismiss") =>
    h.div
      .attr("data-reminder-action", JSON.stringify([item.reminderId, item.version, kind]))
      .children(
        Button(h, {
          label: kind === "snooze" ? "Snooze 10 min" : "Dismiss",
          accessibleLabel: kind === "snooze" ? `Snooze 10 min for ${name}` : `Dismiss ${name}`,
          pending: pending === actionKey(item.reminderId, kind),
          disabled,
          onPress: Message.ClickedAction({ item, action: kind }),
        }),
      );

  const copy = Stack(h, {
    gap: "xsmall",
    children: [
      Text(h, {
        tone: "muted",
        children: [
          labels[item.kind],
          position !== null && h.span.attr("aria-hidden", "true").children(` · ${position}`),
        ],
      }),
      Heading(h, { level: 2, children: [h.bdi.children(item.title)] }),
      timings.map(({ label, date, clock, dateTime }) =>
        Text(h, {
          tone: "muted",
          numbers: true,
          children: [
            label,
            dateTime !== null && [
              " ",
              h.time
                .attr("datetime", dateTime)
                .children(
                  date,
                  clock !== null && " at ",
                  clock !== null && h.span.class("reminder-clock").children(clock),
                ),
            ],
          ],
        }),
      ),
    ],
  });

  const actions = Row(h, { gap: "small", children: [action("snooze"), action("dismiss")] });

  return h.li
    .key(item.reminderId)
    .class("reminder-row")
    .children(Card(h, { children: [Row(h, { grow: "first", children: [copy, actions] })] }));
}

const notices = {
  snoozed: "Reminder snoozed for 10 minutes.",
  dismissed: "Reminder dismissed.",
  stale: "This reminder changed, expired, or is currently unavailable.",
  rejected: "The server rejected this reminder action.",
  unconfirmed: "Couldn’t confirm the reminder action.",
} as const;

export const ReminderInboxNoDeps = Html.component({
  name: "ReminderInbox",
  props: Schema.Struct({ ...Scope, wall: Schema.Boolean, active: Schema.Boolean }),
  model: Schema.Struct({
    loaded: Schema.Boolean,
    pending: Schema.NullOr(Schema.String),
    refreshing: Schema.Boolean,
    retry: Schema.NullOr(Attempt),
    notice: Schema.NullOr(Message.cases.FinishedAction.fields.notice),
  }),
  message: Message,
  events: ReminderInboxEvents,
  restore: false,
  queries: {
    inbox: {
      query: ListReminders,
      args: ({ props: { id, timeZone, active } }) => (active ? { id, timeZone } : undefined),
      dropPrevious: true,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting ? Message.LoadedInbox() : undefined,
    },
  },
}).make({
  init: () => ({ loaded: false, pending: null, refreshing: false, retry: null, notice: null }),
  update: {
    LoadedInbox: ($) => {
      const next = $.evolve({ loaded: true });
      const result = $.queries.inbox;

      return $.props.wall && $.props.active && AsyncResult.isSuccess(result) && !result.waiting
        ? next.emit(
            ReminderInboxEvents.ObservedItems({ items: result.value.items, at: result.timestamp }),
          )
        : $.model.loaded
          ? $.model
          : next;
    },
    PausedInbox: ($) => $.evolve({ loaded: false, notice: null }),
    ReceivedChange: ($) =>
      $.props.active
        ? $.run(
            RefreshReminderInbox.make({ id: $.props.id, timeZone: $.props.timeZone }).pipe(
              Command.asNoop,
            ),
          )
        : $.model,
    ClickedAction: ($, { item, action }) => {
      const { pending, refreshing, retry } = $.model;

      if (!$.props.active || pending !== null || refreshing || retry !== null) return $.model;

      return $.evolve({ pending: actionKey(item.reminderId, action), notice: null }).run(
        ActOnReminder.make({
          id: $.props.id,
          timeZone: $.props.timeZone,
          reminderId: item.reminderId,
          version: item.version,
          action,
          operationId: null,
        }).pipe(Command.afterRefetch("2500 millis")),
      );
    },
    ClickedRetry: ($) => {
      const { retry, pending, refreshing } = $.model;

      if (!$.props.active || pending !== null || refreshing || retry === null) return $.model;

      return $.evolve({ pending: "retry" }).run(
        ActOnReminder.make({
          id: $.props.id,
          timeZone: $.props.timeZone,
          reminderId: retry.reminderId,
          ...retry.payload,
        }).pipe(Command.afterRefetch("2500 millis")),
      );
    },
    ClickedRefresh: ($) => {
      const { pending, refreshing } = $.model;

      if (!$.props.active || pending !== null || refreshing || $.queries.inbox.waiting)
        return $.model;

      return $.evolve({ refreshing: true }).run(
        RefreshReminderInbox.make({ id: $.props.id, timeZone: $.props.timeZone }).pipe(
          Command.afterRefetch("2500 millis"),
        ),
      );
    },
    RefreshedInbox: ($) => {
      const result = $.queries.inbox;

      return AsyncResult.isSuccess(result) && !result.waiting
        ? $.evolve({ refreshing: false, retry: null, notice: null })
        : $.evolve({ refreshing: false });
    },
    FinishedAction: ($, { retry, notice }) => $.evolve({ pending: null, retry, notice }),
    FinishedNotice: ($) => $.evolve({ notice: null }),
  },
  subscriptions: ({ model, props }) => [
    model.notice !== null &&
      model.notice !== "unconfirmed" &&
      Subscription.make(
        `reminder-notice-${model.notice}`,
        Stream.fromEffect(
          Effect.as(
            Effect.sleep(
              model.notice === "stale" || model.notice === "rejected" ? "10 seconds" : "3 seconds",
            ),
            Message.FinishedNotice(),
          ),
        ),
      ),
    !props.active && Subscription.make("pause-reminders", Stream.succeed(Message.PausedInbox())),
    props.active &&
      Subscription.make(
        "reminder-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedChange())),
      ),
    props.active &&
      HtmlSubscription.onVisibility((visible) => (visible ? Message.ReceivedChange() : undefined)),
  ],
  view: (h, { loaded, pending, refreshing, notice, retry }) => {
    if (!h.props.active) return h.text("");

    const result = h.queries.inbox;

    const rows =
      loaded && AsyncResult.isSuccess(result)
        ? describeReminders(result.value.items, result.value.timeZone)
        : [];

    const first = rows[0];
    const failed = AsyncResult.isFailure(result);
    const actionRejected = notice === "stale" || notice === "rejected";
    const visible = rows.length > 0 || failed || retry !== null || actionRejected;
    const blocked = pending !== null || refreshing || retry !== null;
    const controls = rows.map(({ item }) => item.reminderId);

    if (failed || retry !== null) controls.push("refresh");

    if (retry !== null) controls.push("retry-action");

    const status = h.p.attr("role", "status").attr("data-reminder-status", "");

    const feedback = [failed && "Couldn’t load reminders.", retry !== null && notices.unconfirmed]
      .filter(Boolean)
      .join(" ");

    return h.aside
      .class("reminder-inbox")
      .attrs({
        id: h.id("reminder-inbox"),
        "data-screensaver-return": "",
        "aria-label": "Reminders",
        "data-density": h.props.wall ? "wall" : undefined,
        "data-empty": visible ? undefined : "",
        tabindex: "-1",
      })
      .onMount(KeepPanelFocus({ controls }))
      .children(
        HiddenText(h, {
          element: h.p.attr("role", "status").attr("data-reminder-announcement", ""),
          children: [
            first !== undefined && `${labels[first.item.kind]}: ${first.name}`,
            rows.length > 1 && ` and ${rows.length - 1} more`,
          ],
        }),
        Stack(h, {
          gap: "small",
          children: [
            actionRejected
              ? Text(h, { element: status, tone: "warning", children: [notices[notice]] })
              : HiddenText(h, {
                  element: status,
                  children: [notice === null || notice === "unconfirmed" ? "" : notices[notice]],
                }),
            !visible &&
              loaded &&
              h.div.class("reminder-empty").children(Text(h, { children: ["No reminders due."] })),
            rows.length > 0 &&
              h.ul
                .class("reminder-items")
                .attrs({ "aria-label": "Due reminders", role: "list", tabindex: "0" })
                .children(
                  rows.map((row, index) =>
                    reminderRow(
                      h,
                      row,
                      rows.length > 1 ? `${index + 1} of ${rows.length}` : null,
                      pending,
                      blocked,
                    ),
                  ),
                ),
            Alert(h, { tone: "danger", live: true, message: feedback || undefined }),
            (failed || retry !== null) &&
              Row(h, {
                element: h.div.attrs({ role: "group", "aria-label": "Reminder recovery" }),
                gap: "small",
                children: [
                  Button(h, {
                    iconOnly: true,
                    icon: refreshCw,
                    label: "Refresh reminders",
                    pending: refreshing,
                    disabled: pending !== null || result.waiting,
                    onPress: Message.ClickedRefresh(),
                  }),
                  retry !== null &&
                    Button(h, {
                      label: "Retry action",
                      pending: pending === "retry",
                      disabled: pending !== null || refreshing,
                      onPress: Message.ClickedRetry(),
                    }),
                ],
              }),
          ],
        }),
      );
  },
});

export const ReminderInbox = ReminderInboxNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListReminders.layer.pipe(Layer.provide(RemindersApi.layer)),
      ActOnReminder.layer.pipe(Layer.provide(RemindersApi.layer)),
      RefreshReminderInbox.layer,
      HouseholdChanges.layer,
    ),
  ),
);
