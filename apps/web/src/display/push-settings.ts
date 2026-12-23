import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Button } from "#components/ui/button";
import { DisplayId } from "@fridgedoor/domain/displays";
import { PushStatus } from "@fridgedoor/domain/web-push";
import { Base64Url } from "effect/encoding";
import { Effect, Layer, Redacted, Result, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { WebPushApi } from "../services/api.ts";
import { PairingProofStore } from "./pairing-proof.ts";

const browser = { id: DisplayId, linkId: DisplayId };

const Action = Schema.Literals(["check", "enable", "disable", "test"]);

const outcome = {
  status: Schema.NullOr(PushStatus),
  note: Schema.String,
  ready: Schema.Boolean,
  allowed: Schema.Boolean,
};

export const PushMessage = UiSchema.TaggedEnum({
  ClickedNotificationAction: { action: Action },
  FinishedNotificationAction: outcome,
});

const Message = PushMessage;

const testMessages = {
  accepted: "Test sent. Check this device for a Fridgedoor notification.",
  limited: "Wait a minute between tests.",
  failed: "The push service didn’t accept the test. Try again later.",
  expired: "This subscription expired. Turn notifications on again.",
};

const supported = () =>
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "Notification" in window &&
  "PushManager" in window;

const guidance = () =>
  window.isSecureContext
    ? "This browser doesn’t support notifications here. On iPhone or iPad, add Fridgedoor to the Home Screen and open it there."
    : "Open Fridgedoor over HTTPS to use notifications.";

const blocked =
  "Notifications are blocked. Allow them in your browser or device settings, then check again.";

const currentSubscription = async () => {
  const registration = await navigator.serviceWorker.getRegistration("/");

  return registration ? registration.pushManager.getSubscription() : null;
};

async function register(publicKey: string, active: boolean) {
  await navigator.serviceWorker.register("/push-worker.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const existing = await pushManager.getSubscription();
  const key = new Uint8Array(Result.getOrThrow(Base64Url.decode(publicKey)));

  if (existing) {
    const old = existing.options.applicationServerKey;

    if (active && old && Base64Url.encode(new Uint8Array(old)) === publicKey) return existing;
    await existing.unsubscribe();
  }

  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

export class ChangeNotifications extends Command.Service<ChangeNotifications>()(
  "display/ChangeNotifications",
  {
    args: { ...browser, action: Action, status: Schema.NullOr(PushStatus) },
    success: Message.cases.FinishedNotificationAction,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { webPush } = yield* WebPushApi;
      const storage = yield* PairingProofStore;

      const finish = (status: typeof PushStatus.Type | null, note = "", ready = false) =>
        Message.FinishedNotificationAction({
          status,
          note,
          ready,
          allowed: Boolean(
            status?.publicKey && supported() && Notification.permission !== "denied",
          ),
        });

      return ({ id, linkId, action, status }) =>
        Effect.gen(function* () {
          const revision = status?.revision;

          if (action === "enable") {
            if (!supported()) return finish(status, guidance());
            const permission = yield* Effect.tryPromise(() => Notification.requestPermission());

            if (permission !== "granted")
              return finish(
                status,
                permission === "denied" ? blocked : "Notifications remain off.",
              );
          }

          const saved = yield* storage.change(id, (proof) => proof);

          if (!saved) return finish(null, "Check display pairing before trying again.");
          const proof = { id, linkId, token: saved.token };
          const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

          if (action === "disable" && revision) {
            const off = yield* webPush.disable({ payload: { ...proof, revision } });

            if (supported())
              yield* Effect.tryPromise(async () =>
                (await currentSubscription())?.unsubscribe(),
              ).pipe(Effect.ignore);

            return finish(off, "Notifications are off.");
          }

          if (action === "test" && revision) {
            const { result } = yield* webPush.test({ payload: { ...proof, revision } });

            return result === "expired"
              ? finish(
                  { publicKey: status.publicKey, active: false, revision: null },
                  testMessages[result],
                )
              : finish(status, testMessages[result], true);
          }

          if (action === "enable" && status?.publicKey) {
            const publicKey = status.publicKey;
            const current = yield* webPush.status({ payload: { ...proof, timeZone } });

            if (current.publicKey !== publicKey || current.revision !== status.revision)
              return finish(
                null,
                "Notification settings changed. Check again before reconnecting.",
              );

            const sub = yield* Effect.tryPromise(() => register(publicKey, current.active));
            const { auth, p256dh } = sub.toJSON().keys ?? {};

            if (!auth || !p256dh) return finish(status, "Couldn’t read the browser subscription.");
            const subscription = Redacted.make({ endpoint: sub.endpoint, auth, p256dh });

            const next = yield* webPush.subscribe({
              payload: { ...proof, revision: status.revision, publicKey, timeZone, subscription },
            });

            return finish(next, "Notifications are on.", true);
          }

          const next = yield* webPush.status({ payload: { ...proof, timeZone } });

          if (!next.publicKey) return finish(next, "Push delivery is off on this server.");

          if (!supported()) return finish(next, guidance());

          if (Notification.permission === "denied") return finish(next, blocked);

          const ready =
            next.active &&
            Notification.permission === "granted" &&
            (yield* Effect.tryPromise(currentSubscription)) !== null;

          return finish(
            next,
            ready
              ? "Notifications are on."
              : next.revision
                ? "Reconnect to receive notifications."
                : "",
            ready,
          );
        }).pipe(
          Effect.timeout("60 seconds"),
          Effect.catch(() =>
            Effect.succeed(
              finish(null, "Couldn’t confirm notifications. Check the connection and try again."),
            ),
          ),
        );
    }),
  );
}

export const PushLayer = ChangeNotifications.layer.pipe(
  Layer.provide([WebPushApi.layer, PairingProofStore.layer]),
);

export const PushSettingsNoDeps = Html.component({
  name: "PushSettings",
  props: Schema.Struct(browser),
  model: Schema.Struct({ ...outcome, pending: Schema.NullOr(Action) }),
  message: Message,
  restore: false,
}).make({
  init: ($) =>
    $.set({ status: null, note: "", ready: false, allowed: false, pending: "check" }).run(
      ChangeNotifications.make({ ...$.props, action: "check", status: null }),
    ),
  update: {
    ClickedNotificationAction: ($, { action }) =>
      $.model.pending
        ? $.model
        : $.evolve({ pending: action, note: "" }).run(
            ChangeNotifications.make({ ...$.props, action, status: $.model.status }),
          ),
    FinishedNotificationAction: ($, { note, ready, status, allowed }) =>
      $.evolve({ note, ready, status, allowed, pending: null }),
  },
  view: (h, { status, note, pending, ready, allowed }) => {
    const button = (label: string, action: typeof Action.Type) =>
      Button(h, {
        key: action,
        label,
        variant: action === "enable" ? "primary" : "secondary",
        pending: pending === action,
        disabled: pending !== null,
        onPress: Message.ClickedNotificationAction({ action }),
      });

    return h.section
      .attr("tabindex", "-1")
      .attr("aria-label", "Push notifications")
      .onMount(KeepPanelFocus({ controls: [String(ready), note] }))
      .children(
        h.h3("Push notifications"),
        status?.publicKey &&
          h.p(
            "Get alerts even when Fridgedoor is closed. Choose alerts and quiet hours in Reminders. Names and titles stay private.",
          ),
        h.p.attr("role", "status").children(pending ? "Checking notifications…" : note),
        h.div
          .class("editor-actions")
          .children(
            ready
              ? button("Send a test", "test")
              : allowed
                ? button(
                    status?.revision ? "Reconnect notifications" : "Turn on notifications",
                    "enable",
                  )
                : button("Check again", "check"),
            status?.revision && button("Turn off notifications", "disable"),
          ),
      );
  },
});
