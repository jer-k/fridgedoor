import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { readWaiting } from "#queries/retry-failed-read";
import { ListKitchenTimers, monotonicMillis } from "#queries/kitchen-timers";
import { KitchenTimerId, StartKitchenTimer } from "@fridgedoor/domain/kitchen-timers";
import { Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { KeepFocusThroughMove } from "#components/keep-focus-through-move";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Dialog } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { Grid } from "#components/ui/grid";
import { HiddenText } from "#components/ui/hidden-text";
import { List, ListRow } from "#components/ui/list-row";
import { Row } from "#components/ui/row";
import { Separator } from "#components/ui/separator";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { NumberInput } from "#components/ui/number-input";
import { KitchenTimersApi } from "../services/api.ts";
import { timerDisplay, timerTime } from "./timer-display.ts";

const Draft = Schema.Struct({
  name: Schema.String,
  minutes: Schema.String,
  seconds: Schema.String,
});

const DraftField = Schema.Literals(["name", "minutes", "seconds"]);

const draftNumber = (text: string) => (text === "" ? null : Number(text));

const isSecondsPart = Schema.is(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 59 })));

const emptyDraft = { name: "", minutes: "5", seconds: "0" };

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
    isSecondsPart(secondsValue) &&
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
  FocusedTimerForm: {},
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

function timerRows(
  h: Html.H<Message>,
  timers: ReturnType<typeof timerDisplay>,
  disabled: boolean,
  running: typeof Write.cases.Action.Type | null,
) {
  return Stack(h, {
    element: h.ul,
    children: timers.map(({ timer, remaining, state }) =>
      Stack(h, {
        element: h.li.key(timer.id),
        children: [
          Row(h, {
            gap: "small",
            grow: "first",
            justify: "end",
            children: [
              Stack(h, {
                gap: "xsmall",
                children: [
                  Text(h, { strong: true, element: h.bdi, children: [timer.name] }),
                  state === "expired"
                    ? Text(h, { strong: true, tone: "accent", children: ["Finished"] })
                    : Text(h, {
                        numbers: true,
                        children: [
                          state === "paused" && "Paused · ",
                          h.span
                            .attrs({ role: "timer", "aria-live": "off", "aria-label": timer.name })
                            .children(timerTime(remaining)),
                        ],
                      }),
                ],
              }),
              Row(h, {
                gap: "small",
                justify: "end",
                children: availableActions(state).map((action) =>
                  Button(h, {
                    key: action,
                    label: actionLabel[action],
                    accessibleLabel: `${actionLabel[action]} ${timer.name}`,
                    disabled,
                    pending: running?.id === timer.id && running.action === action,
                    onPress: Message.ClickedAction({
                      action,
                      id: timer.id,
                      version: timer.version,
                    }),
                  }),
                ),
              }),
            ],
          }),
          Separator(h),
        ],
      }),
    ),
  });
}

export const KitchenTimersNoDeps = Html.component({
  name: "KitchenTimers",
  props: Schema.Struct({
    alertsOnly: Schema.optional(Schema.Boolean),
    dialogId: Schema.optional(Schema.String),
    fallbackFocusId: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    enteredForm: Schema.Boolean,
    visible: Schema.Boolean,
    online: Schema.Boolean,
    now: Schema.Finite,
    draft: Draft,
    saving: Schema.NullOr(Write),
    unconfirmed: Schema.NullOr(Write),
    error: Schema.NullOr(Schema.Literals(["invalid", "seconds", "conflict", "unconfirmed"])),
  }),
  message: Message,
  restore: false,
  queries: {
    timers: { query: ListKitchenTimers, args: () => ({}) },
  },
}).make({
  init: () => ({
    open: false,
    enteredForm: false,
    visible: false,
    online: true,
    now: 0,
    draft: emptyDraft,
    saving: null,
    unconfirmed: null,
    error: null,
  }),
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    ChangedConnectivity: ($, { online }) => $.evolve({ online }),
    SampledTimerClock: ($, { now }) => $.evolve({ now }),
    OpenedTimers: ($) => $.evolve({ open: true, enteredForm: false }),
    ClosedTimers: ($) => $.evolve({ open: false }),
    FocusedTimerForm: ($) => $.evolve({ enteredForm: true }),
    ChangedDraft: ($, { field, value }) => {
      const { draft, error } = $.model;

      if (draft[field] === value) return $.model;

      return $.evolve({
        draft: { ...draft, [field]: value },
        error: error === "invalid" || (error === "seconds" && field === "seconds") ? null : error,
      });
    },
    SubmittedStart: ($) => {
      const { draft, online, saving, unconfirmed } = $.model;

      if (!online || saving !== null || unconfirmed !== null) return $.model;

      const details = startDetails(draft);

      if (details === null)
        return $.evolve({
          error: isSecondsPart(Number(draft.seconds)) ? "invalid" : "seconds",
        });

      const write = Write.Start({ ...details, id: null });

      return $.evolve({ saving: write, error: null }).run(save(write));
    },
    ClickedAction: ($, { action, id, version }) => {
      const { timers } = $.queries;
      const { online, saving, now, unconfirmed } = $.model;

      if (
        !online ||
        saving !== null ||
        unconfirmed !== null ||
        !AsyncResult.isSuccess(timers) ||
        timers.waiting
      )
        return $.model;

      const row = timerDisplay(timers.value, now).find(({ timer }) => timer.id === id);

      if (
        row === undefined ||
        row.timer.version !== version ||
        !availableActions(row.state).includes(action)
      )
        return $.model;

      const write = Write.Action({ action, id, version });

      return $.evolve({ saving: write, error: null }).run(save(write));
    },
    ClickedRefresh: ($) => $.run(RefreshKitchenTimers.make()),
    ClickedRetry: ($) => {
      const { online, saving, unconfirmed } = $.model;

      return online && saving === null && unconfirmed !== null
        ? $.evolve({ saving: unconfirmed, error: null }).run(save(unconfirmed))
        : $.model;
    },
    StoppedRetrying: ($) => $.evolve({ unconfirmed: null, error: null }),
    SavedWrite: ($, { started }) =>
      $.evolve({ saving: null, unconfirmed: null, draft: started ? emptyDraft : $.model.draft }),
    RejectedWrite: ($, { write, reason }) =>
      $.evolve({
        saving: null,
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
  view: (h, { open, enteredForm, now, draft, online, saving, unconfirmed, error }) => {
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

    const unavailable = presentRead(result).state === "error";

    const status =
      snapshot === null ? (unavailable ? "Unavailable" : "Loading…") : counts || "No timers";

    const locked = !online || saving !== null || unconfirmed !== null;
    const retrying = saving !== null && unconfirmed !== null;
    const attempt = unconfirmed === null ? saving : null;
    const current = AsyncResult.isSuccess(result) && !result.waiting;

    const triggerId = h.id("kitchen-timer-trigger");

    const alertsOnly = h.props.alertsOnly === true;
    const showTrigger = !alertsOnly || finished > 0;
    const triggerLabel = finished === 1 ? "1 timer finished" : `${finished} timers finished`;

    const startLocked = saving !== null || Write.guards.Start(unconfirmed);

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
          onInput: (value) => Message.ChangedDraft({ field: "name", value }),
        }),
    });

    const durationField = (field: "minutes" | "seconds", label: string) =>
      Field(h, {
        key: field,
        label,
        disabled: startLocked,
        error: field === "seconds" && error === "seconds" ? "Enter 0 to 59 seconds." : undefined,
        control: (control) =>
          NumberInput(h, {
            field: control,
            value: draftNumber(draft[field]),
            min: 0,
            onChange: (value) =>
              Message.ChangedDraft({ field, value: value === null ? "" : String(value) }),
          }),
      });

    const minutesField = durationField("minutes", "Minutes");
    const secondsField = durationField("seconds", "Seconds");

    const startButton = Button(h, {
      label: "Start timer",
      variant: "primary",
      type: "submit",
      pending: attempt !== null && Write.guards.Start(attempt),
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
      message: error === null || error === "seconds" ? undefined : writeErrorText[error],
    });

    const retryButton = Button(h, {
      key: "retry",
      label: "Retry timer change",
      pending: retrying,
      disabled: !online || saving !== null,
      onPress: Message.ClickedRetry(),
    });

    const stopButton = Button(h, {
      key: "stop",
      label: "Stop retrying",
      disabled: saving !== null || !current,
      onPress: Message.StoppedRetrying(),
    });

    const timerList =
      timers.length > 0 &&
      timerRows(
        h,
        timers,
        locked || !current,
        attempt !== null && Write.guards.Action(attempt) ? attempt : null,
      );

    const summary = List(h, {
      label: "Timer summary",
      children: [
        ListRow(h, {
          key: "timers",
          id: triggerId,
          title: "Kitchen timers",
          detail: next === undefined ? status : `${status} · ${next.timer.name}`,
          trailing:
            next === undefined
              ? undefined
              : Text(h, {
                  size: "caption",
                  numbers: true,
                  children: [timerTime(next.remaining)],
                }),
          onPress: Message.OpenedTimers(),
        }),
      ],
    });

    const dialog = Dialog(h, {
      id: h.props.dialogId,
      open,
      title: "Kitchen timers",
      keepOpenOnOutsidePress: true,
      focusTitle: !enteredForm,
      triggerId: showTrigger ? triggerId : h.props.fallbackFocusId,
      onSubmit: Message.SubmittedStart(),
      onClose: Message.ClosedTimers(),
      children: [
        alertsOnly &&
          Text(h, {
            tone: "muted",
            element: h.p.attr("role", "status"),
            children: [
              "Kitchen timers are hidden on this display. Finished timers still appear on Today.",
            ],
          }),
        HiddenText(h, {
          element: h.span
            .attr("role", "status")
            .onMount(KeepFocusThroughMove({ restoreInputImmediately: true })),
          children: [status],
        }),
        offlineAlert,
        unavailableAlert,
        timerList,
        writeAlert,
        unconfirmed !== null && Row(h, { children: [retryButton, stopButton] }),
        Stack(h, {
          element: h.div.on("focusin", Message.FocusedTimerForm()),
          children: [
            nameField,
            Grid(h, { minColumn: "medium", children: [minutesField, secondsField] }),
          ],
        }),
      ],
      actions: (close) => [Button(h, { label: "Close", part: close }), startButton],
    });

    const trigger = !alertsOnly
      ? summary
      : showTrigger &&
        Button(h, {
          id: triggerId,
          label: triggerLabel,
          accessibleLabel: `${triggerLabel} · Kitchen timers`,
          opensDialog: true,
          onPress: Message.OpenedTimers(),
        });

    return View.build(
      h.div
        .attr("data-prevent-idle", saving === null ? undefined : "")
        .attr("hidden", !showTrigger && !open ? "" : undefined),
      [
        (showTrigger || open) && reportReadOutage(h, [result], open),
        trigger,
        HiddenText(h, {
          element: h.span.attrs({ role: "status", "aria-hidden": open ? "true" : undefined }),
          children: [!open && (alertsOnly ? finished > 0 && triggerLabel : status)],
        }),
        dialog,
      ],
    );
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
