import { ListReminders } from "#queries/list-reminders";
import { TimeZone } from "@fridgedoor/calendar/model";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Reminder, ReminderActionWrite } from "@fridgedoor/domain/reminders";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { RemindersApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "./reminders.css";

const Attempt = Schema.Struct({
  reminderId: Reminder.fields.reminderId,
  payload: ReminderActionWrite,
});

export const ReminderInboxMessage = UiSchema.TaggedEnum({
  ReceivedChange: {},
  LoadedInbox: {},
  FinishedNotice: {},
  ClickedAction: { item: Reminder, action: ReminderActionWrite.fields.action },
  ClickedRetry: {},
  FinishedAction: {
    retry: Schema.NullOr(Attempt),
    notice: Schema.Literals(["snoozed", "dismissed", "stale", "unconfirmed"]),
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
                  onFailure: (error) =>
                    Predicate.isTagged("Conflict")(error)
                      ? Message.FinishedAction({ retry: null, notice: "stale" })
                      : Message.FinishedAction({
                          retry: { reminderId, payload },
                          notice: "unconfirmed",
                        }),
                }),
              );
          }),
    ),
  );
}

const RefreshInbox = Command.make("reminders/RefreshInbox", { args: Scope }, (args) =>
  ListReminders.invalidate(args),
);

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

const notices = {
  snoozed: "Reminder snoozed for 10 minutes.",
  dismissed: "Reminder dismissed.",
  stale: "This reminder was updated elsewhere.",
  unconfirmed: "Couldn’t confirm the reminder action.",
} as const;

export const ReminderInboxNoDeps = Html.component({
  name: "ReminderInbox",
  props: Schema.Struct({ ...Scope, wall: Schema.Boolean }),
  model: Schema.Struct({
    loaded: Schema.Boolean,
    pending: Schema.Boolean,
    retry: Schema.NullOr(Attempt),
    notice: Schema.NullOr(Message.cases.FinishedAction.fields.notice),
  }),
  message: Message,
  restore: false,
  queries: {
    inbox: {
      query: ListReminders,
      args: ({ props: { id, timeZone } }) => ({ id, timeZone }),
      dropPrevious: true,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting ? Message.LoadedInbox() : undefined,
    },
  },
}).make({
  init: () => ({ loaded: false, pending: false, retry: null, notice: null }),
  update: {
    LoadedInbox: ($) => ($.model.loaded ? $.model : $.evolve({ loaded: true })),
    ReceivedChange: ($) =>
      $.run(RefreshInbox.make({ id: $.props.id, timeZone: $.props.timeZone }).pipe(Command.asNoop)),
    ClickedAction: ($, { item, action }) => {
      if ($.model.pending || $.model.retry !== null) return $.model;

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
      const { retry, pending } = $.model;

      if (pending || $.queries.inbox.waiting) return $.model;

      if (retry === null)
        return $.run(
          RefreshInbox.make({ id: $.props.id, timeZone: $.props.timeZone }).pipe(Command.asNoop),
        );

      return $.evolve({ pending: true }).run(
        ActOnReminder.make({
          id: $.props.id,
          timeZone: $.props.timeZone,
          reminderId: retry.reminderId,
          ...retry.payload,
        }).pipe(Command.afterRefetch("5 seconds")),
      );
    },
    FinishedAction: ($, { retry, notice }) => $.evolve({ pending: false, retry, notice }),
    FinishedNotice: ($) => $.evolve({ notice: null }),
  },
  subscriptions: ({ model }) => [
    model.notice === "stale" &&
      Subscription.make(
        "reminder-notice",
        Stream.fromEffect(Effect.as(Effect.sleep("10 seconds"), Message.FinishedNotice())),
      ),
    Subscription.make(
      "reminder-changes",
      Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedChange())),
    ),
    HtmlSubscription.onVisibility((visible) => (visible ? Message.ReceivedChange() : undefined)),
  ],
  view: (h, { loaded, pending, notice, retry }) => {
    const result = h.queries.inbox;
    const items = loaded && AsyncResult.isSuccess(result) ? result.value.items : [];
    const failed = AsyncResult.isFailure(result);
    const visible = items.length > 0 || failed || retry !== null || notice === "stale";
    const controls = items.map(({ reminderId }) => reminderId);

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
            notice !== null && notice !== "unconfirmed"
              ? notices[notice]
              : items.length === 1 && items[0] !== undefined
                ? `${labels[items[0].kind]}: ${items[0].title}`
                : items.length > 1
                  ? `${items.length} reminders`
                  : "",
          ),
        items.length > 0 &&
          h.ul.class("reminder-items").children(
            items.map((item) =>
              h.li
                .key(item.reminderId)
                .class("reminder-card")
                .children(
                  h.div
                    .class("reminder-copy")
                    .children(h.span(labels[item.kind]), h.strong(item.title)),
                  h.div.class("reminder-actions").children(
                    h.button
                      .class("editor-button")
                      .attrs({
                        type: "button",
                        "aria-label": `Snooze 10 min for ${item.title}`,
                        "aria-disabled": pending || retry !== null ? "true" : undefined,
                      })
                      .on("click", Message.ClickedAction({ item, action: "snooze" }))
                      .children("Snooze 10 min"),
                    h.button
                      .class("editor-button")
                      .attrs({
                        type: "button",
                        "aria-label": `Dismiss ${item.title}`,
                        "aria-disabled": pending || retry !== null ? "true" : undefined,
                      })
                      .on("click", Message.ClickedAction({ item, action: "dismiss" }))
                      .children("Dismiss"),
                  ),
                ),
            ),
          ),
        notice === "stale" && h.p.class("reminder-feedback").children(notices.stale),
        (failed || retry !== null) &&
          h.div.class("reminder-feedback").children(
            h.p
              .attr("role", "alert")
              .children(retry === null ? "Couldn’t load reminders." : notices.unconfirmed),
            h.button
              .class("editor-button")
              .attrs({
                type: "button",
                "aria-disabled": pending || result.waiting ? "true" : undefined,
              })
              .on("click", Message.ClickedRetry())
              .children(retry === null ? "Retry reminders" : "Retry action"),
          ),
      );
  },
});

export const ReminderInbox = ReminderInboxNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListReminders.layer.pipe(Layer.provide(RemindersApi.layer)),
      ActOnReminder.layer.pipe(Layer.provide(RemindersApi.layer)),
      HouseholdChanges.layer,
    ),
  ),
);
