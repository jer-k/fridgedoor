import { KeepPanelFocus } from "#components/keep-panel-focus";
import { ListCalendars } from "#queries/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "../components/ui/button.ts";
import { AdminApi, GooglePermissionsApi } from "../services/api.ts";

const Props = Schema.Struct({
  accessId: Schema.String,
  calendarId: Id,
  linkId: Id,
  accountUpdatedAt: Id,
  remoteId: Schema.String,
  enabled: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  RequestedChange: {},
  CancelledChange: {},
  ConfirmedChange: {},
  FinishedChange: { message: Schema.String },
});

/** Only a deliberate confirmation can open the native administrator sign-in prompt. */
class ChangeGoogleAccess extends Command.Service<ChangeGoogleAccess>()(
  "calendar/ChangeGoogleAccess",
  {
    args: Props.fields,
    success: Message,
    invalidates: () => [ListCalendars],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { admin } = yield* AdminApi;
      const { calendars } = yield* GooglePermissionsApi;

      return ({ calendarId, linkId, accountUpdatedAt, enabled }) =>
        admin.get().pipe(
          Effect.andThen(() =>
            calendars.setGoogleWrites({
              params: { calendarId },
              payload: { linkId, accountUpdatedAt, enabled: !enabled },
            }),
          ),
          Effect.match({
            onSuccess: () =>
              Message.FinishedChange({ message: "Access updated. Check the calendar status." }),
            onFailure: (error) =>
              Message.FinishedChange({
                message: Predicate.isTagged(error, "AdminRequired")
                  ? "Administrator sign-in is required. Try again when ready."
                  : Predicate.isTagged(error, "ReadOnlyCalendar")
                    ? "Choose a secondary calendar with permission to edit events. Check Google access before trying again."
                    : "Access change unconfirmed. Reload Settings and check this calendar before trying again.",
              }),
          }),
        );
    }),
  );
}

export const GoogleWriteSettingsNoDeps = Html.component({
  name: "GoogleWriteSettings",
  props: Props,
  model: Schema.Struct({
    confirm: Schema.Boolean,
    pending: Schema.Boolean,
    message: Schema.String,
  }),
  message: Message,
  restore: false,
}).make({
  init: () => ({ confirm: false, pending: false, message: "" }),
  update: {
    RequestedChange: ($) => ($.model.pending ? $.model : $.evolve({ confirm: true, message: "" })),
    CancelledChange: ($) => ($.model.pending ? $.model : $.evolve({ confirm: false })),
    ConfirmedChange: ($) =>
      !$.model.confirm || $.model.pending
        ? $.model
        : $.evolve({ pending: true }).run(
            ChangeGoogleAccess.make($.props).pipe(Command.afterRefetch("5 seconds")),
          ),
    FinishedChange: ($, { message }) => $.evolve({ pending: false, confirm: false, message }),
  },
  view: (h, { confirm, pending, message }) => {
    const { enabled, remoteId } = h.props;
    const label = enabled ? "Turn off Google writes" : "Allow Google writes";

    return h.div
      .onMount(
        KeepPanelFocus({ controls: confirm ? ["cancel"] : [], fallbackId: h.props.accessId }),
      )
      .children(
        h.p(remoteId),
        confirm &&
          h.p(
            enabled
              ? "Stop household changes to this Google calendar? Events will still sync from Google."
              : "Everyone with household access, including connected assistants, will be able to add, change and delete events on this Google calendar. Only enable this on a trusted network.",
          ),
        h.div.class("editor-actions").children(
          confirm &&
            Button(h, {
              key: "cancel",
              label: "Cancel",
              disabled: pending,
              onPress: Message.CancelledChange(),
            }),
          Button(h, {
            key: "change",
            id: h.props.accessId,
            accessibleLabel: confirm
              ? `Confirm as administrator · ${remoteId}`
              : `${label} · ${remoteId}`,
            label: confirm ? "Confirm as administrator" : label,
            pending,
            onPress: confirm ? Message.ConfirmedChange() : Message.RequestedChange(),
          }),
        ),
        h.p.attr("role", "status").children(message),
      );
  },
});

export const GoogleWriteSettings = GoogleWriteSettingsNoDeps.pipe(
  Component.provide(
    ChangeGoogleAccess.layer.pipe(Layer.provide([AdminApi.layer, GooglePermissionsApi.layer])),
  ),
);
