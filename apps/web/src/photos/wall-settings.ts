import { DisplayId } from "@fridgedoor/domain/displays";
import { Effect, Layer, Queue, Redacted, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { KeepPanelFocus } from "../components/keep-panel-focus.ts";
import { Offer, WallAccess, wallFailure } from "./wall-access.ts";
import { guardConfirmationPress } from "../components/confirmation-press.ts";
import { observeCache, trust } from "./wall-cache.ts";

const secret = Schema.Redacted(Schema.String);

const offered = Schema.Redacted(Offer);

const empty = Redacted.make("");

const Model = Schema.Struct({
  offer: Schema.NullOr(offered),
  saved: Schema.NullOr(DisplayId),
  code: secret,
  offline: Schema.Boolean,
  busy: Schema.Boolean,
  feedback: Schema.String,
});

const Message = UiSchema.TaggedEnum({
  CacheChanged: { grantId: Schema.NullOr(DisplayId) },
  IgnoredPress: {},
  RequestedOffer: {},
  EnteredCode: { code: secret },
  ChangedOffline: { offline: Schema.Boolean },
  ApprovedAlbum: {},
  StoppedAlbum: {},
  ReadAlbum: {
    offer: Schema.NullOr(offered),
    saved: Schema.NullOr(DisplayId),
    feedback: Schema.String,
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
  Schema.Struct({ type: Schema.Literal("stop"), grantId: DisplayId }),
]);

const watch = Mount.makeStream(
  "HouseholdApproval",
  { args: { id: DisplayId } },
  (_root: HTMLElement, { id }) =>
    Stream.callback<typeof Message.Type>((queue) =>
      Effect.callback<never>((_, signal) => {
        const update = () => {
          void trust(signal)
            .then((record) => {
              if (!signal.aborted)
                Queue.offerUnsafe(
                  queue,
                  Message.CacheChanged({ grantId: record?.id === id ? record.grantId : null }),
                );
            })
            .catch(() => undefined);
        };

        observeCache(signal, update);
        update();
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
                saved: record?.id === id ? record.grantId : null,
                feedback,
              }),
            onFailure: () =>
              Message.ReadAlbum({
                offer: null,
                saved: null,
                feedback: "Allow browser storage to use household photos.",
              }),
          }),
        );

      const request = Effect.gen(function* () {
        if (action.type === "stop") return yield* Effect.as(access.stop(id, action.grantId), null);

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
};

export const WallSettingsNoDeps = Html.component({
  name: "WallSettings",
  props: Schema.Struct({ id: DisplayId }),
  model: Model,
  message: Message,
  restore: false,
}).make({
  init: () => initial,
  update: {
    CacheChanged: ($, { grantId }) => {
      if ($.model.busy || $.model.saved === grantId) return $.model;

      return $.evolve({
        ...initial,
        saved: grantId,
        feedback: grantId
          ? "An album is approved on this browser. Check for details."
          : "The household album is no longer available here.",
      });
    },
    IgnoredPress: ($) => $.evolve({ feedback: "Review the album and press Approve again." }),
    RequestedOffer: ($) =>
      $.model.busy
        ? $.model
        : $.evolve({ ...initial, busy: true }).run(
            ManageAlbum.make({ id: $.props.id, action: { type: "check" } }),
          ),
    EnteredCode: ($, { code }) => $.evolve({ code }),
    ChangedOffline: ($, { offline }) => $.evolve({ offline }),
    ApprovedAlbum: ($) => {
      const { offer, busy, offline, code } = $.model;

      if (!offer || busy || Redacted.value(offer).active) return $.model;

      return $.evolve({ busy: true, code: empty }).run(
        ManageAlbum.make({ id: $.props.id, action: { type: "approve", offer, code, offline } }),
      );
    },
    StoppedAlbum: ($) =>
      $.model.saved && !$.model.busy
        ? $.evolve({ ...initial, busy: true }).run(
            ManageAlbum.make({ id: $.props.id, action: { type: "stop", grantId: $.model.saved } }),
          )
        : $.model,
    ReadAlbum: ($, { offer, saved, feedback }) =>
      $.evolve({
        ...initial,
        offer,
        saved,
        feedback,
        offline: offer ? Redacted.value(offer).offline : false,
      }),
  },
  view: (h, model) => wallPanel(h, model, h.props.id),
});

export const WallSettings = WallSettingsNoDeps.pipe(
  Component.provide([ManageAlbum.layer.pipe(Layer.provide(WallAccess.layer))]),
);

function wallPanel(h: Html.H<typeof Message.Type>, model: typeof Model.Type, id: string) {
  const { busy, saved, feedback } = model;
  const offer = model.offer && Redacted.value(model.offer);
  const code = Redacted.value(model.code);

  const approve =
    offer !== null &&
    !offer.active &&
    h.div.class("album-section").children(
      h.p(
        offer.name
          ? "Show " + offer.name + " and future updates here?"
          : "Use the code from your administrator to show the assigned album and future updates on this display.",
      ),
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
      h.p
        .class("settings-card-note")
        .children(
          "Up to 32 copies can play offline in this open browser. Removed photos may stay visible for 15 minutes after the last check.",
        ),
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
    );

  const controls = h.div
    .class("album-section")
    .onMount(watch({ id }))
    .children(
      h.p
        .class("settings-card-note")
        .children(
          "Ask an administrator to assign an album to this linked display. Photos saved only in this browser stay separate.",
        ),
      Button(h, { label: "Check for album", pending: busy, onPress: Message.RequestedOffer() }),
      h.p
        .attr("role", "status")
        .children(
          feedback,
          offer?.active &&
            "Showing " +
              offer.name +
              " when the screensaver starts. " +
              (offer.offline
                ? "Offline copies expire after 15 minutes without a check."
                : "Requires a connection."),
        ),
      approve,
      saved !== null &&
        Button(h, {
          label: "Stop album",
          disabled: busy,
          onPress: Message.StoppedAlbum(),
        }),
    );

  const card = Card(h, { title: "Household album", children: [controls] });

  return View.build(
    h.div
      .class("settings-card")
      .attr("tabindex", "-1")
      .onMount(KeepPanelFocus({ controls: [String(busy), saved ?? "", offer?.grantId ?? ""] })),
    [card],
  );
}
