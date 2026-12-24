import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { readWaiting } from "#queries/retry-failed-read";
import { ListKitchenTimers, monotonicMillis } from "#queries/kitchen-timers";
import { KitchenTimerId, StartKitchenTimer } from "@fridgedoor/domain/kitchen-timers";
import { Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Dialog } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { KitchenTimersApi } from "../services/api.ts";
import { timerDisplay, timerTime } from "./timer-display.ts";
import "./kitchen-timers.css";

const Draft = Schema.Struct({
  name: Schema.String,
  minutes: Schema.String,
  seconds: Schema.String,
});

const DraftField = Schema.Literals(["name", "minutes", "seconds"]);

const emptyDraft = { name: "", minutes: "5", seconds: "0" };

const nameInput = Html.ref("KitchenTimerName", "input");

const focusName = HtmlCommand.focus(nameInput, () => Component.noop);

const StartDetails = Schema.Struct({
  name: StartKitchenTimer.fields.name,
  durationMs: StartKitchenTimer.fields.durationMs,
});

const isStartDetails = Schema.is(StartDetails);

function startDetails({ name, minutes, seconds }: typeof Draft.Type) {
  const secondsValue = Number(seconds);
  const minutesValue = Number(minutes);
  const details = { name, durationMs: (minutesValue * 60 + secondsValue) * 1000 };

  return Number.isInteger(minutesValue) &&
    minutesValue >= 0 &&
    Number.isInteger(secondsValue) &&
    secondsValue >= 0 &&
    secondsValue < 60 &&
    isStartDetails(details)
    ? details
    : null;
}

const Action = Schema.Struct({
  action: Schema.Literals(["pause", "resume", "cancel", "dismiss"]),
  id: KitchenTimerId,
  version: Schema.String.check(Schema.isUUID()),
});

const Write = UiSchema.TaggedEnum({
  Start: { ...StartDetails.fields, id: Schema.NullOr(KitchenTimerId) },
  Action: Action.fields,
});

const Message = UiSchema.TaggedEnum({
  ChangedVisibility: { visible: Schema.Boolean },
  ChangedConnectivity: { online: Schema.Boolean },
  SampledTimerClock: { now: Schema.Finite },
  OpenedTimers: {},
  ClosedTimers: {},
  FocusedDraftField: { field: DraftField },
  RestoredNameFocus: {},
  ChangedDraft: { field: DraftField, value: Schema.String },
  SubmittedStart: {},
  ClickedAction: Action.fields,
  ClickedRefresh: {},
  ClickedRetry: {},
  StoppedRetrying: {},
  SavedWrite: { started: Schema.Boolean },
  RejectedWrite: {
    write: Write,
    reason: Schema.Literals(["conflict", "unconfirmed"]),
  },
});

type Message = typeof Message.Type;

const isConflict = Predicate.isTagged("Conflict");

const isMissing = Predicate.isTagged("NotFound");

const writeErrorText = {
  invalid: "Enter a name and a duration between one second and 24 hours.",
  conflict: "The timer changed. Review the current timers before trying again.",
  unconfirmed: "Couldn’t confirm the change. Retry to send the same request.",
};

class RefreshKitchenTimers extends Command.Service<RefreshKitchenTimers>()(
  "kitchen-timers/RefreshKitchenTimers",
  { invalidates: () => [ListKitchenTimers] },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

function sendAction(
  api: KitchenTimersApi["Service"]["kitchenTimers"],
  write: typeof Write.cases.Action.Type,
) {
  const request = { params: { timerId: write.id }, payload: { version: write.version } };

  switch (write.action) {
    case "pause":
      return api.pause(request).pipe(Effect.asVoid);
    case "resume":
      return api.resume(request).pipe(Effect.asVoid);
    case "cancel":
      return api.cancel(request);
    case "dismiss":
      return api.dismiss(request);
  }
}

class WriteKitchenTimer extends Command.Service<WriteKitchenTimer>()("kitchen-timers/Write", {
  args: { write: Write },
  success: Message,
  invalidates: () => [ListKitchenTimers],
}) {
  static readonly layer = this.toLayer(
    Effect.map(KitchenTimersApi, ({ kitchenTimers }) => ({ write }) => {
      const run = (attempt: typeof Write.Type, request: ReturnType<typeof sendAction>) =>
        request.pipe(
          Effect.timeout("6 seconds"),
          Effect.match({
            onSuccess: () => Message.SavedWrite({ started: Write.guards.Start(attempt) }),
            onFailure: (error) =>
              Message.RejectedWrite({
                write: attempt,
                reason: isConflict(error) || isMissing(error) ? "conflict" : "unconfirmed",
              }),
          }),
        );

      if (Write.guards.Action(write)) return run(write, sendAction(kitchenTimers, write));

      const payload = {
        id: write.id ?? SecureRandom.uuidV4Unsafe(),
        name: write.name,
        durationMs: write.durationMs,
      };

      return run(Write.Start(payload), kitchenTimers.start({ payload }).pipe(Effect.asVoid));
    }),
  );
}

const save = (write: typeof Write.Type) =>
  WriteKitchenTimer.make({ write }).pipe(Command.afterRefetch("6 seconds"));

const clockTicks = Stream.tick("1 second").pipe(
  Stream.mapEffect(() => monotonicMillis),
  Stream.map((now) => Message.SampledTimerClock({ now })),
);

const actionsByState = {
  running: ["pause", "cancel"],
  paused: ["resume", "cancel"],
  expired: ["dismiss"],
} as const;

const actionLabel = { pause: "Pause", resume: "Resume", cancel: "Cancel", dismiss: "Dismiss" };

function availableActions(
  state: keyof typeof actionsByState,
): ReadonlyArray<typeof Action.Type.action> {
  return actionsByState[state];
}

function timerRows(h: Html.H<Message>, timers: ReturnType<typeof timerDisplay>, disabled: boolean) {
  return h.ul.class("kitchen-timer-list").children(
    timers.map(({ timer, remaining, state }) =>
      h.li
        .key(timer.id)
        .class("kitchen-timer-row")
        .children(
          h.div
            .class("kitchen-timer-reading")
            .children(
              h.bdi.children(timer.name),
              state === "expired"
                ? h.strong.class("kitchen-timer-finished").children("Finished")
                : h.span.children(
                    state === "paused" && "Paused · ",
                    h.span
                      .class("kitchen-timer-time")
                      .attrs({ role: "timer", "aria-live": "off", "aria-label": timer.name })
                      .children(timerTime(remaining)),
                  ),
            ),
          h.div.class("kitchen-timer-actions").children(
            availableActions(state).map((action) =>
              Button(h, {
                key: action,
                label: actionLabel[action],
                accessibleLabel: `${actionLabel[action]} ${timer.name}`,
                disabled,
                onPress: Message.ClickedAction({ action, id: timer.id, version: timer.version }),
              }),
            ),
          ),
        ),
    ),
  );
}

export const KitchenTimersNoDeps = Html.component({
  name: "KitchenTimers",
  props: Schema.Struct({
    alertsOnly: Schema.optional(Schema.Boolean),
    dialogId: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    visible: Schema.Boolean,
    online: Schema.Boolean,
    now: Schema.Finite,
    draft: Draft,
    focusedDraftField: Schema.NullOr(DraftField),
    saving: Schema.Boolean,
    unconfirmed: Schema.NullOr(Write),
    error: Schema.NullOr(Schema.Literals(["invalid", "conflict", "unconfirmed"])),
  }),
  message: Message,
  restore: false,
  queries: {
    timers: { query: ListKitchenTimers, args: () => ({}) },
  },
}).make({
  init: () => ({
    open: false,
    visible: false,
    online: true,
    now: 0,
    draft: emptyDraft,
    focusedDraftField: null,
    saving: false,
    unconfirmed: null,
    error: null,
  }),
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    ChangedConnectivity: ($, { online }) => $.evolve({ online }),
    SampledTimerClock: ($, { now }) => $.evolve({ now }),
    OpenedTimers: ($) => $.evolve({ open: true, focusedDraftField: null }),
    ClosedTimers: ($) => $.evolve({ open: false }),
    FocusedDraftField: ($, { field }) => $.evolve({ focusedDraftField: field }),
    RestoredNameFocus: ($) => $.run(focusName),
    ChangedDraft: ($, { field, value }) =>
      $.evolve({
        draft: { ...$.model.draft, [field]: value },
        error: $.model.error === "invalid" ? null : $.model.error,
      }),
    SubmittedStart: ($) => {
      const { draft, online, saving, unconfirmed } = $.model;

      if (!online || saving || unconfirmed !== null) return $.model;

      const details = startDetails(draft);

      return details === null
        ? $.evolve({ error: "invalid" })
        : $.evolve({ saving: true, error: null }).run(save(Write.Start({ ...details, id: null })));
    },
    ClickedAction: ($, { action, id, version }) => {
      const { timers } = $.queries;
      const { online, saving, now, unconfirmed } = $.model;

      if (
        !online ||
        saving ||
        unconfirmed !== null ||
        !AsyncResult.isSuccess(timers) ||
        timers.waiting
      )
        return $.model;

      const row = timerDisplay(timers.value, now).find(({ timer }) => timer.id === id);

      return row !== undefined &&
        row.timer.version === version &&
        availableActions(row.state).includes(action)
        ? $.evolve({ saving: true, error: null }).run(save(Write.Action({ action, id, version })))
        : $.model;
    },
    ClickedRefresh: ($) => $.run(RefreshKitchenTimers.make()),
    ClickedRetry: ($) => {
      const { online, saving, unconfirmed } = $.model;

      return online && !saving && unconfirmed !== null
        ? $.evolve({ saving: true, error: null }).run(save(unconfirmed))
        : $.model;
    },
    StoppedRetrying: ($) => $.evolve({ unconfirmed: null, error: null }),
    SavedWrite: ($, { started }) =>
      $.evolve({ saving: false, unconfirmed: null, draft: started ? emptyDraft : $.model.draft }),
    RejectedWrite: ($, { write, reason }) =>
      $.evolve({
        saving: false,
        unconfirmed: reason === "unconfirmed" ? write : null,
        error: reason,
      }),
  },
  subscriptions: ({ model, queries }) => [
    HtmlSubscription.onVisibility((visible) => Message.ChangedVisibility({ visible })),
    HtmlSubscription.onConnectivity((online) => Message.ChangedConnectivity({ online })),
    model.visible &&
      timerDisplay(Option.getOrNull(AsyncResult.value(queries.timers)), model.now).some(
        ({ state }) => state === "running",
      ) &&
      Subscription.make("timer-clock", clockTicks),
  ],
  view: (h, { open, now, draft, focusedDraftField, online, saving, unconfirmed, error }) => {
    const result = h.queries.timers;
    const snapshot = shownReadValue(result) ?? null;
    const timers = timerDisplay(snapshot, now);
    const running = timers.filter(({ state }) => state === "running");
    const finished = timers.filter(({ state }) => state === "expired").length;
    const paused = timers.length - running.length - finished;

    const next = running.reduce<(typeof running)[number] | undefined>(
      (earliest, row) =>
        earliest === undefined || row.remaining < earliest.remaining ? row : earliest,
      undefined,
    );

    const pausedCount = paused > 0 ? `${paused} paused` : null;
    const finishedCount = finished > 0 ? `${finished} finished` : null;

    const counts = [running.length > 0 && `${running.length} running`, pausedCount, finishedCount]
      .filter(Boolean)
      .join(" · ");

    const finishedLabel =
      finishedCount !== null && h.strong.class("kitchen-timer-finished").children(finishedCount);

    const unavailable = presentRead(result).state === "error";

    const status =
      snapshot === null ? (unavailable ? "Unavailable" : "Loading…") : counts || "No timers";

    const locked = !online || saving || unconfirmed !== null;
    const current = AsyncResult.isSuccess(result) && !result.waiting;

    const statusId = h.id("kitchen-timer-status");

    const alertsOnly = h.props.alertsOnly === true;
    const showTrigger = !alertsOnly || finished > 0;
    const triggerLabel = finished === 1 ? "1 timer finished" : `${finished} timers finished`;

    const startLocked = saving || Write.guards.Start(unconfirmed);

    const nameField = Field(h, {
      key: "name",
      label: "Timer name",
      disabled: startLocked,
      control: (control) =>
        Input(h, {
          field: control,
          value: draft.name,
          maxLength: 120,
          required: true,
          ref: nameInput,
          onInput: (value) => Message.ChangedDraft({ field: "name", value }),
        }),
    });

    const durationInput = (field: "minutes" | "seconds", label: string, max: string) =>
      h.label.class("editor-field").children(
        label,
        h.input
          .attr("autofocus", field === focusedDraftField ? "" : undefined)
          .value(draft[field])
          .disabled(startLocked)
          .attrs({ type: "number", min: "0", max, inputmode: "numeric" })
          .on("focus", Message.FocusedDraftField({ field }))
          .on("input", ({ value }) => Message.ChangedDraft({ field, value })),
      );

    const startButton = Button(h, {
      label: "Start timer",
      variant: "primary",
      type: "submit",
      disabled: locked,
    });

    const offlineAlert =
      !online &&
      Alert(h, { tone: "warning", message: "Offline. Timers will sync when you reconnect." });

    const retryLoadingButton = Button(h, {
      label: "Retry loading timers",
      pending: readWaiting(result),
      disabled: !online,
      onPress: Message.ClickedRefresh(),
    });

    const unavailableAlert =
      unavailable &&
      Alert(h, {
        tone: "warning",
        message: "Couldn’t refresh timers.",
        action: retryLoadingButton,
      });

    const writeAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: error === null ? undefined : writeErrorText[error],
    });

    const retryButton = Button(h, {
      key: "retry",
      label: "Retry timer change",
      pending: saving,
      disabled: !online,
      onPress: Message.ClickedRetry(),
    });

    const stopButton = Button(h, {
      key: "stop",
      label: "Stop retrying",
      disabled: saving || !current,
      onPress: Message.StoppedRetrying(),
    });

    const timerList = timers.length > 0 && timerRows(h, timers, locked || !current);

    return Dialog(h, {
      id: h.props.dialogId,
      open,
      title: "Kitchen timers",
      keepOpenOnOutsidePress: true,
      focusTitle: focusedDraftField === null,
      onOpen: Message.OpenedTimers(),
      onClose: Message.ClosedTimers(),
      trigger: (part) =>
        View.build(
          h.div
            .class(showTrigger ? "kitchen-timers" : "kitchen-timers-hidden")
            .attr("data-prevent-idle", saving ? "" : undefined),
          [
            (showTrigger || open) && reportReadOutage(h, [result], open),
            showTrigger &&
              part(h.button.class("kitchen-timer-trigger"))
                .attrs({
                  "aria-label": alertsOnly ? `${triggerLabel} · Kitchen timers` : "Kitchen timers",
                  "aria-describedby": open || alertsOnly ? undefined : statusId,
                })
                .children(
                  h.strong.children(alertsOnly ? triggerLabel : "Kitchen timers"),
                  !alertsOnly &&
                    h.span
                      .class("kitchen-timer-summary")
                      .attr("aria-hidden", "true")
                      .children(
                        next !== undefined
                          ? [
                              h.bdi.children(next.timer.name),
                              h.span
                                .class("kitchen-timer-time")
                                .children(timerTime(next.remaining)),
                              finishedLabel,
                            ]
                          : finishedCount !== null
                            ? [pausedCount !== null && `${pausedCount} ·`, finishedLabel]
                            : status,
                      ),
                ),
            h.span
              .class("kitchen-timer-announcement")
              .id(statusId)
              .attrs({ role: "status", "aria-hidden": open ? "true" : undefined })
              .children(!open && (alertsOnly ? finished > 0 && triggerLabel : status)),
          ],
        ),
      children: [
        alertsOnly &&
          h.p
            .class("kitchen-timer-note")
            .attr("role", "status")
            .children(
              "Kitchen timers are hidden on this display. Finished timers still appear on Today.",
            ),
        h.span.class("kitchen-timer-announcement").attr("role", "status").children(status),
        offlineAlert,
        unavailableAlert,
        timerList,
        writeAlert,
        unconfirmed !== null &&
          h.div.class("kitchen-timer-actions").children(retryButton, stopButton),
        h.form
          .class("kitchen-timer-form")
          .on("submit", Message.SubmittedStart())
          .children(
            h.div
              .attrs({
                tabindex: "-1",
                autofocus: focusedDraftField === "name" ? "" : undefined,
              })
              .on("focus", Message.RestoredNameFocus())
              .on("focusin", Message.FocusedDraftField({ field: "name" }))
              .children(nameField),
            h.div
              .class("kitchen-timer-duration")
              .children(
                durationInput("minutes", "Minutes", "1440"),
                durationInput("seconds", "Seconds", "59"),
              ),
            h.div.class("kitchen-timer-start").children(startButton),
          ),
      ],
      actions: (close) => [Button(h, { label: "Close", part: close })],
    });
  },
});

export const KitchenTimers = KitchenTimersNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListKitchenTimers.layer,
      RefreshKitchenTimers.layer,
      WriteKitchenTimer.layer,
    ).pipe(Layer.provide(KitchenTimersApi.layer)),
  ),
);
