import { ListKitchenTimers, monotonicMillis } from "#queries/kitchen-timers";
import { KitchenTimerId, StartKitchenTimer } from "@fridgedoor/domain/kitchen-timers";
import { Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Button, Dialog } from "effect/ui/kit";
import { KitchenTimersApi } from "../services/api.ts";
import { timerDisplay, timerTime } from "./timer-display.ts";
import "./kitchen-timers.css";

const Draft = Schema.Struct({
  name: Schema.String,
  minutes: Schema.String,
  seconds: Schema.String,
});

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
  ChangedDraft: { field: Schema.Literals(["name", "minutes", "seconds"]), value: Schema.String },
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
          h.div.class("editor-choices").children(
            availableActions(state).map((action) =>
              Button(h, {
                element: h.button
                  .key(action)
                  .class("editor-button")
                  .attr("aria-label", `${actionLabel[action]} ${timer.name}`),
                props: { disabled, focusableWhenDisabled: true },
                onPress: Message.ClickedAction({ action, id: timer.id, version: timer.version }),
              }).children(actionLabel[action]),
            ),
          ),
        ),
    ),
  );
}

export const KitchenTimersNoDeps = Html.component({
  name: "KitchenTimers",
  model: Schema.Struct({
    open: Schema.Boolean,
    visible: Schema.Boolean,
    online: Schema.Boolean,
    now: Schema.Finite,
    draft: Draft,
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
    saving: false,
    unconfirmed: null,
    error: null,
  }),
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    ChangedConnectivity: ($, { online }) => $.evolve({ online }),
    SampledTimerClock: ($, { now }) => $.evolve({ now }),
    OpenedTimers: ($) => $.evolve({ open: true }),
    ClosedTimers: ($) => $.evolve({ open: false }),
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
  view: (h, { open, now, draft, online, saving, unconfirmed, error }) => {
    const result = h.queries.timers;
    const snapshot = Option.getOrNull(AsyncResult.value(result));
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

    const unavailable = AsyncResult.isFailure(result);

    const status =
      snapshot === null ? (unavailable ? "Unavailable" : "Loading…") : counts || "No timers";

    const locked = !online || saving || unconfirmed !== null;
    const current = AsyncResult.isSuccess(result) && !result.waiting;

    const statusId = h.id("kitchen-timer-status");

    return Dialog(h, {
      props: { open, disablePointerDismissal: true },
      onEmit: {
        RequestedOpen: () => Message.OpenedTimers(),
        RequestedClose: () => Message.ClosedTimers(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div
          .class("kitchen-timers")
          .attr("data-prevent-idle", saving ? "" : undefined)
          .children(
            dialog
              .trigger(h.button.class("kitchen-timer-trigger"))
              .attrs({
                "aria-label": "Kitchen timers",
                "aria-describedby": open ? undefined : statusId,
              })
              .children(
                h.strong.children("Kitchen timers"),
                h.span
                  .class("kitchen-timer-summary")
                  .attr("aria-hidden", "true")
                  .children(
                    next !== undefined
                      ? [
                          h.bdi.children(next.timer.name),
                          h.span.class("kitchen-timer-time").children(timerTime(next.remaining)),
                          finishedLabel,
                        ]
                      : finishedCount !== null
                        ? [pausedCount !== null && `${pausedCount} ·`, finishedLabel]
                        : status,
                  ),
              ),
            !open &&
              h.span
                .class("kitchen-timer-announcement")
                .id(statusId)
                .attr("role", "status")
                .children(status),
            dialog.portal(h.div)?.children(
              dialog.backdrop(h.div.class("editor-backdrop")),
              dialog.viewport(h.div.class("editor-viewport")).children(
                dialog.popup(h.div.class("editor-panel")).children(
                  h.div
                    .class("kitchen-timer-heading")
                    .children(
                      dialog.title(h.h2).children("Kitchen timers"),
                      dialog.close(h.button.class("editor-button")).children("Close"),
                    ),
                  h.span
                    .class("kitchen-timer-announcement")
                    .attr("role", "status")
                    .children(status),
                  !online && h.p.children("Offline. Timers will sync when you reconnect."),
                  unavailable && h.p.children("Couldn’t refresh timers."),
                  unavailable &&
                    h.button
                      .class("editor-button")
                      .disabled(!online || result.waiting)
                      .on("click", Message.ClickedRefresh())
                      .children("Retry loading timers"),
                  timers.length > 0 && timerRows(h, timers, locked || !current),
                  error !== null &&
                    h.p.class("editor-error").attr("role", "alert").children(writeErrorText[error]),
                  unconfirmed !== null &&
                    h.div.class("editor-choices").children(
                      h.button
                        .class("editor-button")
                        .disabled(!online || saving)
                        .on("click", Message.ClickedRetry())
                        .children("Retry timer change"),
                      h.button
                        .class("editor-button")
                        .disabled(saving || !current)
                        .on("click", Message.StoppedRetrying())
                        .children("Stop retrying"),
                    ),
                  h.form
                    .class("kitchen-timer-form")
                    .on("submit", Message.SubmittedStart())
                    .children(
                      h.fieldset.disabled(saving || Write.guards.Start(unconfirmed)).children(
                        h.label.class("editor-field").children(
                          "Timer name",
                          h.input
                            .attrs({ required: "", maxlength: "120" })
                            .value(draft.name)
                            .on("input", ({ value }) =>
                              Message.ChangedDraft({ field: "name", value }),
                            ),
                        ),
                        h.div.class("kitchen-timer-duration").children(
                          h.label.class("editor-field").children(
                            "Minutes",
                            h.input
                              .attrs({
                                type: "number",
                                min: "0",
                                max: "1440",
                                inputmode: "numeric",
                              })
                              .value(draft.minutes)
                              .on("input", ({ value }) =>
                                Message.ChangedDraft({ field: "minutes", value }),
                              ),
                          ),
                          h.label.class("editor-field").children(
                            "Seconds",
                            h.input
                              .attrs({ type: "number", min: "0", max: "59", inputmode: "numeric" })
                              .value(draft.seconds)
                              .on("input", ({ value }) =>
                                Message.ChangedDraft({ field: "seconds", value }),
                              ),
                          ),
                        ),
                      ),
                      h.button
                        .class("editor-button editor-primary")
                        .attr("type", "submit")
                        .disabled(locked)
                        .children("Start timer"),
                    ),
                ),
              ),
            ),
          ),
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
