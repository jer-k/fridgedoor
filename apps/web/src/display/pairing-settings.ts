import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { HiddenText } from "#components/ui/hidden-text";
import { IconButton } from "#components/ui/icon-button";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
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

/** What the card is waiting for: its first status, a pressed button, or nothing. */
const Running = Schema.NullOr(Schema.Literals(["check", "retry", "start", "unlink"]));

const Model = Schema.Struct({
  ...PairingResult.fields,
  running: Running,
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
    running: null,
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
      running: "check",
      confirming: null,
      expired: false,
    }).run(RequestPairing.make({ id: $.props.id, request: { action: "status" } })),
  subscriptions: ({ props, model }) => {
    const { status, running, issue } = model;
    const pending = status?.state === "pending";

    const retry = issue === "unavailable" || issue === "changed";
    const interval = pending && !model.expired ? 4_000 : retry || pending ? 10_000 : 90_000;

    return [
      running === null &&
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
      $.model.running !== null || $.model.status?.state === "linked"
        ? $.model
        : $.evolve({ running: "start", issue: null }).run(
            RequestPairing.make({ id: $.props.id, request: { action: "start" } }),
          ),
    ClickedRetry: ($) =>
      $.model.running !== null
        ? $.model
        : $.evolve({ running: "retry", issue: null }).run(
            RequestPairing.make({ id: $.props.id, request: { action: "status" } }),
          ),
    ClickedUnlink: ($) =>
      $.model.running !== null || $.model.status?.state !== "linked"
        ? $.model
        : $.evolve({ confirming: $.model.status.linkId }),
    ClickedCancel: ($) => $.evolve({ confirming: null }),
    ConfirmedUnlink: ($) => {
      const { confirming, status, running } = $.model;

      if (running !== null || status?.state !== "linked" || confirming !== status.linkId)
        return $.model;

      return $.evolve({ running: "unlink", confirming: null, issue: null }).run(
        RequestPairing.make({ id: $.props.id, request: { action: "unlink", linkId: confirming } }),
      );
    },
    FinishedRequest: ($, { result, started }) => received($.model, result, started),
    ReceivedStatus: ($, { result }) =>
      $.model.running !== null ? $.model : received($.model, result),
    ReachedExpiry: ($, { expiresAt }) =>
      $.model.status?.state === "pending" && $.model.status.expiresAt === expiresAt
        ? $.evolve({ expired: true, challenge: null })
        : $.model,
  },
  view: (h, { status, challenge, running, expired, confirming, issue }) => {
    const code = challenge === null ? null : Redacted.value(challenge.code);
    const linked = status?.state === "linked";
    const pending = status?.state === "pending";
    const busy = running !== null;
    const unlinking = running === "unlink";
    const reviewing = confirming !== null || unlinking;

    const note = (text: string, role?: "status") =>
      Text(h, { element: role ? h.p.attr("role", role) : h.p, tone: "muted", children: [text] });

    const issueAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: issue === null ? undefined : issues[issue],
    });

    const retryButton =
      (issue !== null || running === "retry") &&
      IconButton(h, {
        key: "retry",
        icon: refreshCw,
        label: "Check pairing status",
        pending: running === "retry",
        disabled: busy,
        onPress: Message.ClickedRetry(),
      });

    const reviewButton =
      linked &&
      Button(h, {
        key: "review",
        label: reviewing ? "Cancel" : "Unlink",
        accessibleLabel: reviewing ? undefined : "Unlink this display",
        disabled: busy,
        onPress: reviewing ? Message.ClickedCancel() : Message.ClickedUnlink(),
      });

    const confirmButton =
      linked &&
      reviewing &&
      Button(h, {
        key: "confirm",
        label: "Confirm unlink",
        variant: "danger",
        pending: unlinking,
        disabled: busy,
        onPress: Message.ConfirmedUnlink(),
      });

    const codeButton =
      !linked &&
      (status !== null || running === "check") &&
      Button(h, {
        key: "code",
        label: pending || expired ? "New code" : "Get code",
        accessibleLabel:
          pending || expired ? "New code for display pairing" : "Get code for display pairing",
        pending: running === "start",
        disabled: busy,
        onPress: Message.ClickedGetCode(),
      });

    const approval =
      pending &&
      !expired &&
      !busy &&
      Stack(h, {
        children: [
          Stack(h, {
            element: h.div.attr("role", "status"),
            children:
              code !== null
                ? [
                    Text(h, {
                      children: [
                        "Enter this code in household administration on your other device.",
                      ],
                    }),
                    h.strong.class("pairing-code").children(`${code.slice(0, 4)} ${code.slice(4)}`),
                  ]
                : [
                    Text(h, {
                      children: [
                        "Waiting for approval. If you don’t have the code, request a new one.",
                      ],
                    }),
                  ],
          }),
          note(
            status.remainingMs <= 60_000
              ? "Code expires in under a minute."
              : `Code expires in about ${Math.ceil(status.remainingMs / 60_000)} minutes.`,
          ),
        ],
      });

    return h.div
      .attrs({ role: "group", "aria-label": "Display pairing", tabindex: "-1" })
      .onMount(
        KeepPanelFocus({
          controls: [status?.state ?? "checking", running ?? "", confirming ?? "", issue ?? ""],
        }),
      )
      .children(
        Card(h, {
          title: "Display pairing",
          headingLevel: 3,
          children: [
            h.props.demo &&
              note("Public demo. Anyone can approve a display. Use sample data only."),
            linked
              ? Text(h, {
                  element: h.p.attr("role", "status"),
                  tone: "muted",
                  children: ["Linked as ", h.strong(status.name)],
                })
              : status === null && running === "check"
                ? note("Checking pairing…", "status")
                : note(
                    "Give this browser a name so you can manage its display settings from household administration.",
                  ),
            status === null &&
              running === "retry" &&
              HiddenText(h, {
                element: h.p.attr("role", "status"),
                children: ["Checking pairing…"],
              }),
            approval,
            expired &&
              !busy &&
              note("Pairing code expired. Request a new code to try again.", "status"),
            reviewing &&
              note(
                "Unlink this browser from household administration? Its settings and private photos will stay on this device.",
              ),
            issueAlert,
            Row(h, {
              element: h.div.key("actions"),
              justify: "end",
              gap: "small",
              children: [retryButton, reviewButton, confirmButton, codeButton],
            }),
          ],
        }),
      );
  },
});

export const PairingSettings = PairingSettingsNoDeps.pipe(
  Component.provide(RequestPairing.layer.pipe(Layer.provideMerge(DisplayPairingClient.layer))),
);
