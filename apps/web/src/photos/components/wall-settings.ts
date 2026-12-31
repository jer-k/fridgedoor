import { DisplayId } from "@fridgedoor/domain/displays";
import { Effect, Layer, Queue, Redacted, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { HiddenText } from "#components/ui/hidden-text";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Row } from "#components/ui/row";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Offer, WallAccess, wallFailure } from "../services/wall-access.ts";
import { guardConfirmationPress } from "#components/confirmation-press";
import { disableAlbum, observeCache, trust, type Trust } from "../services/wall-cache.ts";

const secret = Schema.Redacted(Schema.String);

const offered = Schema.Redacted(Offer);

const empty = Redacted.make("");

const availability = Schema.Literals(["unknown", "disabled", "enabled"]);

const approval = Schema.NullOr(Schema.Struct({ epoch: Schema.String, active: Schema.Boolean }));

const summary = (record: Trust | null, id: string) =>
  record?.id === id ? { epoch: record.epoch, active: record.grantId !== null } : null;

const Model = Schema.Struct({
  offer: Schema.NullOr(offered),
  saved: approval,
  code: secret,
  offline: Schema.Boolean,
  busy: Schema.Boolean,
  feedback: Schema.String,
  stopResult: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  CacheChanged: { saved: approval },
  IgnoredPress: {},
  RequestedOffer: {},
  EnteredCode: { code: secret },
  ChangedOffline: { offline: Schema.Boolean },
  ApprovedAlbum: {},
  StoppedAlbum: {},
  ReadAlbum: {
    offer: Schema.NullOr(offered),
    saved: approval,
    feedback: Schema.String,
    stopResult: Schema.Boolean,
  },
});

const action = Schema.Union([
  Schema.Struct({ type: Schema.Literal("check") }),
  Schema.Struct({
    type: Schema.Literal("approve"),
    offer: offered,
    code: secret,
    offline: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("stop"), epoch: Schema.String }),
]);

const watch = Mount.makeStream(
  "HouseholdApproval",
  { args: { id: DisplayId, disabled: Schema.Boolean } },
  (_root: HTMLElement, { id, disabled }) =>
    Stream.callback<typeof Message.Type>((queue) =>
      Effect.callback<never>((_, signal) => {
        const update = () => {
          void trust(signal)
            .then((record) => {
              if (!signal.aborted)
                Queue.offerUnsafe(queue, Message.CacheChanged({ saved: summary(record, id) }));
            })
            .catch(() => undefined);
        };

        observeCache(signal, update);

        if (disabled) void disableAlbum(signal).then(update, update);
        else update();
      }),
    ),
);

const deliberate = Mount.makeStream("GuardWallApproval", {}, (root: HTMLElement) =>
  Stream.callback<typeof Message.Type>((queue) =>
    Effect.callback<never>((_, signal) => {
      guardConfirmationPress(
        root,
        performance.now(),
        () => Queue.offerUnsafe(queue, Message.IgnoredPress()),
        signal,
      );
    }),
  ),
);

class ManageAlbum extends Command.Service<ManageAlbum>()("photos/ManageAlbum", {
  args: { id: DisplayId, action },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(WallAccess, (access) => ({ id, action }) => {
      const finish = (feedback: string, offer: typeof Offer.Type | null = null) =>
        Effect.tryPromise(trust).pipe(
          Effect.match({
            onSuccess: (record) =>
              Message.ReadAlbum({
                offer: offer && Redacted.make(offer),
                saved: summary(record, id),
                stopResult: action.type === "stop",
                feedback,
              }),
            onFailure: () =>
              Message.ReadAlbum({
                offer: null,
                saved: null,
                stopResult: action.type === "stop",
                feedback: "Allow browser storage to use household photos.",
              }),
          }),
        );

      const request = Effect.gen(function* () {
        if (action.type === "stop") return yield* Effect.as(access.stop(id, action.epoch), null);

        if (action.type === "check") return yield* access.inspect(id);
        const offer = Redacted.value(action.offer);

        return yield* access.accept(
          id,
          offer,
          offer.requiresCode ? action.code : null,
          action.offline,
        );
      });

      return request.pipe(
        Effect.matchEffect({
          onSuccess: (offer) =>
            finish(offer === null ? "Household photos removed from this browser." : "", offer),
          onFailure: (error) => finish(wallFailure(error)),
        }),
      );
    }),
  );
}

const initial = {
  offer: null,
  saved: null,
  code: empty,
  offline: false,
  busy: false,
  feedback: "",
  stopResult: false,
};

export const WallSettingsNoDeps = Html.component({
  name: "WallSettings",
  props: Schema.Struct({ id: DisplayId, availability }),
  model: Model,
  message: Message,
  restore: false,
}).make({
  init: () => initial,
  update: {
    CacheChanged: ($, { saved }) => {
      if ($.model.busy || $.model.saved?.epoch === saved?.epoch) return $.model;

      return $.evolve({
        ...initial,
        saved,
        feedback: saved?.active
          ? "An album is approved on this browser. Check for details."
          : "The household album is no longer available here.",
      });
    },
    IgnoredPress: ($) => $.evolve({ feedback: "Review the album and press Approve again." }),
    RequestedOffer: ($) =>
      $.model.busy || $.props.availability !== "enabled"
        ? $.model
        : $.evolve({ ...initial, busy: true }).run(
            ManageAlbum.make({ id: $.props.id, action: { type: "check" } }),
          ),
    EnteredCode: ($, { code }) => $.evolve({ code }),
    ChangedOffline: ($, { offline }) => $.evolve({ offline }),
    ApprovedAlbum: ($) => {
      const { offer, busy, offline, code } = $.model;

      if (!offer || $.props.availability !== "enabled" || busy || Redacted.value(offer).active)
        return $.model;

      return $.evolve({ busy: true, code: empty }).run(
        ManageAlbum.make({ id: $.props.id, action: { type: "approve", offer, code, offline } }),
      );
    },
    StoppedAlbum: ($) =>
      $.model.saved && !$.model.busy
        ? $.evolve({ ...initial, busy: true }).run(
            ManageAlbum.make({
              id: $.props.id,
              action: { type: "stop", epoch: $.model.saved.epoch },
            }),
          )
        : $.model,
    ReadAlbum: ($, { offer, saved, feedback, stopResult }) =>
      $.evolve({
        ...initial,
        offer,
        saved,
        feedback,
        stopResult,
        offline: offer ? Redacted.value(offer).offline : false,
      }),
  },
  view: (h, model) => wallPanel(h, model, h.props.id, h.props.availability),
});

export const WallSettings = WallSettingsNoDeps.pipe(
  Component.provide([ManageAlbum.layer.pipe(Layer.provide(WallAccess.layer))]),
);

function wallPanel(
  h: Html.H<typeof Message.Type>,
  model: typeof Model.Type,
  id: string,
  status: typeof availability.Type,
) {
  const enabled = status === "enabled";
  const { busy, saved, feedback } = model;
  const offer = model.offer && Redacted.value(model.offer);
  const code = Redacted.value(model.code);

  const approve =
    offer !== null &&
    !offer.active &&
    Stack(h, {
      children: [
        Text(h, {
          children: [
            offer.name
              ? "Show " + offer.name + " and future updates here?"
              : "Use the code from your administrator to show the assigned album and future updates on this display.",
          ],
        }),
        offer.requiresCode &&
          Field(h, {
            key: "code",
            label: "Photo code",
            disabled: busy,
            control: (field) =>
              Input(h, {
                field,
                value: code,
                onInput: (value) => Message.EnteredCode({ code: Redacted.make(value) }),
              }),
          }),
        Field(h, {
          key: "offline",
          label: "Keep offline copies for 15 minutes",
          kind: "checkbox",
          disabled: busy,
          control: (field) =>
            Checkbox(h, {
              field,
              checked: model.offline,
              onToggle: (offline) => Message.ChangedOffline({ offline }),
            }),
        }),
        Text(h, {
          tone: "muted",
          children: [
            "Up to 32 copies can play offline in this open browser. Removed photos may stay visible for 15 minutes after the last check.",
          ],
        }),
        Row(h, {
          justify: "end",
          children: [
            h.div
              .key(offer.grantId)
              .onMount(deliberate({}))
              .children(
                Button(h, {
                  label: "Approve album",
                  variant: "primary",
                  disabled:
                    busy ||
                    (offer.requiresCode && !/^[2-9A-HJ-NP-Z]{8}$/iu.test(code.replaceAll(" ", ""))),
                  onPress: Message.ApprovedAlbum(),
                }),
              ),
          ],
        }),
      ],
    });

  const notice =
    enabled || model.stopResult
      ? feedback
      : status === "disabled"
        ? "The household photo library is off. You can forget the photo key on this browser."
        : "Couldn’t check library access. You can still remove local access.";

  const playing =
    enabled &&
    offer?.active &&
    "Showing " +
      offer.name +
      " when the screensaver starts. " +
      (offer.offline
        ? "Offline copies expire after 15 minutes without a check."
        : "Requires a connection.");

  const controls = Stack(h, {
    children: [
      enabled &&
        Text(h, {
          tone: "muted",
          children: [
            "Ask an administrator to assign an album to this linked display. Photos saved only in this browser stay separate.",
          ],
        }),
      enabled &&
        Button(h, { label: "Check for album", pending: busy, onPress: Message.RequestedOffer() }),
      notice || playing
        ? Text(h, { element: h.p.attr("role", "status"), children: [notice, playing] })
        : HiddenText(h, { element: h.p.attr("role", "status"), children: [] }),
      enabled && approve,
      saved !== null &&
        Button(h, {
          label: saved.active ? "Stop album" : "Forget photo access",
          disabled: busy,
          onPress: Message.StoppedAlbum(),
        }),
    ],
  });

  const show = enabled || saved !== null || model.stopResult;
  const card = Card(h, { title: "Household album", headingLevel: 3, children: [controls] });

  const observer = h.span
    .key(status)
    .attr("hidden", "")
    .onMount(watch({ id, disabled: status === "disabled" }));

  return View.build(
    h.div
      .attr("hidden", show ? undefined : "")
      .attr("tabindex", "-1")
      .onMount(
        KeepPanelFocus({
          controls: [status, String(busy), saved?.epoch ?? "", offer?.grantId ?? ""],
        }),
      ),
    [observer, show && card],
  );
}
