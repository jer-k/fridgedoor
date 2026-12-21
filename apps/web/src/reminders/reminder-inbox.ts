import { reminderTiming, reminderTimingLabel } from "#domain/reminder-timing";
import { ListReminders } from "#queries/list-reminders";
import { TimeZone } from "@fridgedoor/calendar/model";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Reminder, ReminderActionWrite } from "@fridgedoor/domain/reminders";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClientError } from "effect/http";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { RemindersApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { guardReminderPress } from "./reminder-press.ts";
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
                Effect.timeout("5 seconds"),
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

/** Keep focus in the inbox if a live update removes the focused control. */
export const KeepReminderFocus = Mount.make(
  "KeepReminderFocus",
  { args: { controls: Schema.Array(Schema.String) } },
  (root: HTMLElement, _, changes) =>
    Effect.gen(function* () {
      const document = root.ownerDocument;
      const window = document.defaultView;

      if (window === null) return Component.noop;

      const listeners = new AbortController();
      const { signal } = listeners;
      let focused: Element | null = null;
      let timer: number | undefined;

      const rememberFocus = () => {
        const active = document.activeElement;

        focused = root.contains(active) && active !== root ? active : null;
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          guardReminderPress(root, signal);
          rememberFocus();
          root.addEventListener("focusin", rememberFocus, { signal });
          root.addEventListener(
            "focusout",
            () => {
              window.clearTimeout(timer);
              timer = window.setTimeout(rememberFocus, 0);
            },
            { signal },
          );
        }),
        () =>
          Effect.sync(() => {
            listeners.abort();
            window.clearTimeout(timer);
          }),
      );

      yield* Stream.runForEach(changes, () =>
        Effect.sync(() => {
          if (
            focused !== null &&
            !focused.isConnected &&
            document.activeElement === document.body
          ) {
            root.focus({ preventScroll: true });
          }

          rememberFocus();
        }),
      );

      return Component.noop;
    }),
);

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
    pending: Schema.Boolean,
    refreshing: Schema.Boolean,
    retry: Schema.NullOr(Attempt),
    notice: Schema.NullOr(Message.cases.FinishedAction.fields.notice),
  }),
  message: Message,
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
  init: () => ({ loaded: false, pending: false, refreshing: false, retry: null, notice: null }),
  update: {
    LoadedInbox: ($) => ($.model.loaded ? $.model : $.evolve({ loaded: true })),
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

      if (!$.props.active || pending || refreshing || retry !== null) return $.model;

      return $.evolve({ pending: true, notice: null }).run(
        ActOnReminder.make({
          id: $.props.id,
          timeZone: $.props.timeZone,
          reminderId: item.reminderId,
          version: item.version,
          action,
          operationId: null,
        }).pipe(Command.afterRefetch("5 seconds")),
      );
    },
    ClickedRetry: ($) => {
      const { retry, pending, refreshing } = $.model;

      if (!$.props.active || pending || refreshing || retry === null) return $.model;

      return $.evolve({ pending: true }).run(
        ActOnReminder.make({
          id: $.props.id,
          timeZone: $.props.timeZone,
          reminderId: retry.reminderId,
          ...retry.payload,
        }).pipe(Command.afterRefetch("5 seconds")),
      );
    },
    ClickedRefresh: ($) => {
      if (!$.props.active || $.model.pending || $.model.refreshing || $.queries.inbox.waiting)
        return $.model;

      return $.evolve({ refreshing: true }).run(
        RefreshReminderInbox.make({ id: $.props.id, timeZone: $.props.timeZone }).pipe(
          Command.afterRefetch("6 seconds"),
        ),
      );
    },
    RefreshedInbox: ($) => {
      const result = $.queries.inbox;

      return AsyncResult.isSuccess(result) && !result.waiting
        ? $.evolve({ refreshing: false, retry: null, notice: null })
        : $.evolve({ refreshing: false });
    },
    FinishedAction: ($, { retry, notice }) => $.evolve({ pending: false, retry, notice }),
    FinishedNotice: ($) => $.evolve({ notice: null }),
  },
  subscriptions: ({ model, props }) => [
    model.notice !== null &&
      model.notice !== "unconfirmed" &&
      Subscription.make(
        "reminder-notice",
        Stream.fromEffect(Effect.as(Effect.sleep("3 seconds"), Message.FinishedNotice())),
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
    const blocked = pending || refreshing || retry !== null;
    const controls = rows.map(({ item }) => item.reminderId);

    if (failed || retry !== null) controls.push("retry");

    return h.aside
      .class("reminder-inbox")
      .attrs({
        "aria-label": "Reminders",
        "data-density": h.props.wall ? "wall" : undefined,
        "data-empty": visible ? undefined : "",
        tabindex: "-1",
      })
      .onMount(KeepReminderFocus({ controls }))
      .children(
        h.div
          .class("reminder-announcement")
          .attr("role", "status")
          .children(
            first === undefined
              ? ""
              : [
                  `${labels[first.item.kind]}: ${first.name}`,
                  rows.length > 1 ? ` and ${rows.length - 1} more` : "",
                ].join(""),
          ),
        h.p
          .class("reminder-action-status")
          .attr("role", "status")
          .attr("data-visible", actionRejected ? "" : undefined)
          .children(notice === null || notice === "unconfirmed" ? "" : notices[notice]),
        !visible && loaded && h.p.class("reminder-empty").children("No reminders due."),
        rows.length > 0 &&
          h.ul
            .class("reminder-items")
            .attrs({
              "aria-label": "Due reminders",
              role: "list",
              tabindex: rows.length > 1 ? "0" : undefined,
            })
            .children(
              rows.map(({ item, timings, name }) =>
                h.li
                  .key(item.reminderId)
                  .class("reminder-row")
                  .children(
                    h.div.class("reminder-copy").children(
                      h.span.class("reminder-kind").children(labels[item.kind]),
                      h.strong.attr("dir", "auto").children(item.title),
                      timings.map(({ label, date, clock, dateTime }) =>
                        h.span
                          .class("reminder-timing")
                          .children(
                            dateTime === null
                              ? label
                              : [
                                  `${label} `,
                                  h.time
                                    .attr("datetime", dateTime)
                                    .children(
                                      date,
                                      clock !== null && " at ",
                                      clock !== null &&
                                        h.span.class("reminder-clock").children(clock),
                                    ),
                                ],
                          ),
                      ),
                    ),
                    h.div.class("reminder-actions").children(
                      h.button
                        .class("editor-button")
                        .attrs({
                          type: "button",
                          "data-reminder-action": JSON.stringify([
                            item.reminderId,
                            item.version,
                            "snooze",
                          ]),
                          "aria-label": `Snooze 10 min for ${name}`,
                          "aria-disabled": blocked ? "true" : undefined,
                        })
                        .on("click", Message.ClickedAction({ item, action: "snooze" }))
                        .children("Snooze 10 min"),
                      h.button
                        .class("editor-button")
                        .attrs({
                          type: "button",
                          "data-reminder-action": JSON.stringify([
                            item.reminderId,
                            item.version,
                            "dismiss",
                          ]),
                          "aria-label": `Dismiss ${name}`,
                          "aria-disabled": blocked ? "true" : undefined,
                        })
                        .on("click", Message.ClickedAction({ item, action: "dismiss" }))
                        .children("Dismiss"),
                    ),
                  ),
              ),
            ),
        (failed || retry !== null) &&
          h.div.class("reminder-feedback").children(
            h.p
              .attr("role", "alert")
              .children(
                failed && "Couldn’t load reminders.",
                failed && retry !== null && " ",
                retry !== null && notices.unconfirmed,
              ),
            h.div.class("reminder-actions").children(
              h.button
                .class("editor-button")
                .attrs({
                  type: "button",
                  "aria-disabled": pending || refreshing || result.waiting ? "true" : undefined,
                })
                .on("click", Message.ClickedRefresh())
                .children("Refresh reminders"),
              retry !== null &&
                h.button
                  .class("editor-button")
                  .attrs({
                    type: "button",
                    "aria-disabled": pending || refreshing ? "true" : undefined,
                  })
                  .on("click", Message.ClickedRetry())
                  .children("Retry action"),
            ),
          ),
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
