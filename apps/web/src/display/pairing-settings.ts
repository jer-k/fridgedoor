import { PushSettingsNoDeps, PushLayer } from "./push-settings.ts";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Effect, Layer, Redacted, Schema, Stream } from "effect";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import {
  DisplayPairingClient,
  PairingAction,
  PairingIssue,
  PairingResult,
} from "./display-pairing.ts";
import "./display-settings.css";

export const PairingMessage = UiSchema.TaggedEnum({
  ClickedGetCode: {},
  ClickedUnlink: {},
  ClickedCancel: {},
  ConfirmedUnlink: {},
  ClickedRetry: {},
  ReachedExpiry: { expiresAt: Schema.Natural },
  ReceivedStatus: { result: PairingResult },
  FinishedRequest: { result: PairingResult, started: Schema.Boolean },
});

const Message = PairingMessage;

export class RequestPairing extends Command.Service<RequestPairing>()("display/RequestPairing", {
  args: { id: DisplayId, request: PairingAction },
  success: Message.cases.FinishedRequest,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DisplayPairingClient,
      (client) =>
        ({ id, request }) =>
          client
            .request(id, request)
            .pipe(
              Effect.map((result) =>
                Message.FinishedRequest({ result, started: request.action === "start" }),
              ),
            ),
    ),
  );
}

const Model = Schema.Struct({
  ...PairingResult.fields,
  saving: Schema.Boolean,
  confirming: Schema.NullOr(DisplayId),
  expired: Schema.Boolean,
});

function received(
  model: typeof Model.Type,
  result: typeof PairingResult.Type,
  started = false,
): typeof Model.Type {
  const status = result.status ?? model.status;
  const pending = status?.state === "pending";
  const sameCode = pending && status.expiresAt === model.challenge?.expiresAt;
  const sameGeneration = result.generation === null || result.generation === model.generation;
  const limitedStart = started && result.issue === "limited";
  const confirmed = !started || result.status !== null || limitedStart;

  const challenge =
    result.challenge ??
    (sameCode && confirmed && result.issue !== "changed" && (sameGeneration || limitedStart)
      ? model.challenge
      : null);

  const expired =
    (status?.state === "unlinked" && (model.expired || model.status?.state === "pending")) ||
    (pending &&
      (status.remainingMs === 0 ||
        (model.expired &&
          model.status?.state === "pending" &&
          status.expiresAt === model.status.expiresAt)));

  return {
    status,
    challenge: expired ? null : challenge,
    generation: expired || challenge === null ? null : (result.generation ?? model.generation),
    confirming:
      status?.state === "linked" && status.linkId === model.confirming ? model.confirming : null,
    issue: result.issue ?? (pending && model.issue === "limited" ? "limited" : null),
    saving: false,
    expired,
  };
}

const issues = {
  storage: "Pairing needs browser storage. Allow site data on this device and try again.",
  unavailable: "Couldn’t confirm pairing. Check the connection and try again.",
  limited: "Too many pairing attempts. Wait a few minutes before requesting another code.",
  conflict: "Pairing changed. Check the display in household administration before trying again.",
  changed: "Pairing may still be finishing. Check the status again.",
  forbidden: "Pairing is unavailable. Check that household administration is enabled.",
} satisfies Record<typeof PairingIssue.Type, string>;

export const PairingSettingsNoDeps = Html.component({
  name: "PairingSettings",
  props: Schema.Struct({ id: DisplayId, demo: Schema.Boolean }),
  model: Model,
  message: Message,
  restore: false,
}).make({
  init: ($) =>
    $.set({
      status: null,
      challenge: null,
      generation: null,
      issue: null,
      saving: true,
      confirming: null,
      expired: false,
    }).run(RequestPairing.make({ id: $.props.id, request: { action: "status" } })),
  subscriptions: ({ props, model }) => {
    const { status, saving, issue } = model;
    const pending = status?.state === "pending";

    const retry = issue === "unavailable" || issue === "changed";
    const interval = pending && !model.expired ? 4_000 : retry || pending ? 10_000 : 90_000;

    return [
      !saving &&
        issue !== "forbidden" &&
        issue !== "storage" &&
        (pending || status?.state === "linked" || retry) &&
        Subscription.make("CheckPairing", [props.id, interval] as const, ([id, interval]) =>
          Stream.tick(interval).pipe(
            Stream.drop(1),
            Stream.mapEffect(() =>
              Effect.gen(function* () {
                const client = yield* DisplayPairingClient;
                const result = yield* client.request(id, { action: "status" });

                return Message.ReceivedStatus({ result });
              }),
            ),
          ),
        ),
      pending &&
        !model.expired &&
        Subscription.make(
          "ExpirePairingCode",
          [status.expiresAt, status.remainingMs] as const,
          ([expiresAt, remainingMs]) =>
            Stream.fromEffect(
              Effect.gen(function* () {
                yield* Effect.sleep(remainingMs);

                return Message.ReachedExpiry({ expiresAt });
              }),
            ),
        ),
    ];
  },
  update: {
    ClickedGetCode: ($) =>
      $.model.saving || $.model.status?.state === "linked"
        ? $.model
        : $.evolve({ saving: true, issue: null }).run(
            RequestPairing.make({ id: $.props.id, request: { action: "start" } }),
          ),
    ClickedRetry: ($) =>
      $.model.saving
        ? $.model
        : $.evolve({ saving: true, issue: null }).run(
            RequestPairing.make({ id: $.props.id, request: { action: "status" } }),
          ),
    ClickedUnlink: ($) =>
      $.model.saving || $.model.status?.state !== "linked"
        ? $.model
        : $.evolve({ confirming: $.model.status.linkId }),
    ClickedCancel: ($) => $.evolve({ confirming: null }),
    ConfirmedUnlink: ($) => {
      const { confirming, status, saving } = $.model;

      if (saving || status?.state !== "linked" || confirming !== status.linkId) return $.model;

      return $.evolve({ saving: true, confirming: null, issue: null }).run(
        RequestPairing.make({ id: $.props.id, request: { action: "unlink", linkId: confirming } }),
      );
    },
    FinishedRequest: ($, { result, started }) => received($.model, result, started),
    ReceivedStatus: ($, { result }) => ($.model.saving ? $.model : received($.model, result)),
    ReachedExpiry: ($, { expiresAt }) =>
      $.model.status?.state === "pending" && $.model.status.expiresAt === expiresAt
        ? $.evolve({ expired: true, challenge: null })
        : $.model,
  },
  view: (h, { status, challenge, saving, expired, confirming, issue }) => {
    const heading = h.id("heading");
    const code = challenge === null ? null : Redacted.value(challenge.code);
    const linked = status?.state === "linked";
    const pending = status?.state === "pending";

    const button = (text: string, message: typeof Message.Type, primary = false) =>
      h.button
        .class("editor-button", primary && "editor-primary")
        .attr("type", "button")
        .disabled(saving)
        .on("click", message)
        .children(text);

    return h.section
      .class("settings-panel display-settings pairing-settings")
      .attr("aria-labelledby", heading)
      .attr("tabindex", "-1")
      .onMount(
        KeepPanelFocus({
          controls: [
            status?.state ?? "checking",
            saving ? "saving" : "ready",
            confirming ?? "",
            issue ?? "",
          ],
        }),
      )
      .children(
        h.h2.attr("id", heading).children("Display pairing"),
        h.props.demo && h.p("Public demo. Anyone can approve a display. Use sample data only."),
        linked
          ? h.p.attr("role", "status").children("Linked as ", h.strong(status.name))
          : h.p(
              "Give this browser a name so you can manage its display settings from household administration.",
            ),
        status === null && saving && h.p.attr("role", "status").children("Checking pairing…"),
        pending &&
          !expired &&
          !saving &&
          h.div.children(
            h.div
              .attr("role", "status")
              .children(
                code !== null
                  ? [
                      h.p("Enter this code in household administration on your other device."),
                      h.strong
                        .class("pairing-code")
                        .children(`${code.slice(0, 4)} ${code.slice(4)}`),
                    ]
                  : h.p("Waiting for approval. If you don’t have the code, request a new one."),
              ),
            h.p(
              status.remainingMs <= 60_000
                ? "Code expires in under a minute."
                : `Code expires in about ${Math.ceil(status.remainingMs / 60_000)} minutes.`,
            ),
          ),
        expired &&
          !saving &&
          h.p
            .attr("role", "status")
            .children("Pairing code expired. Request a new code to try again."),
        confirming !== null &&
          h.p(
            "Unlink this browser from household administration? Its settings and private photos will stay on this device.",
          ),
        issue !== null && h.p.attr("role", "alert").children(issues[issue]),
        h.div
          .class("editor-actions")
          .children(
            issue !== null && button("Check pairing status", Message.ClickedRetry()),
            linked
              ? confirming === null
                ? button("Unlink this display", Message.ClickedUnlink())
                : [
                    button("Cancel", Message.ClickedCancel()),
                    button("Confirm unlink", Message.ConfirmedUnlink()),
                  ]
              : status !== null &&
                  button(
                    pending || expired ? "Get new pairing code" : "Get pairing code",
                    Message.ClickedGetCode(),
                    true,
                  ),
          ),
        linked &&
          !h.props.demo &&
          PushSettingsNoDeps(h, {
            key: status.linkId,
            props: { id: h.props.id, linkId: status.linkId },
          }),
      );
  },
});

export const PairingSettings = PairingSettingsNoDeps.pipe(
  Component.provide(PushLayer),
  Component.provide(RequestPairing.layer.pipe(Layer.provideMerge(DisplayPairingClient.layer))),
);
