import { HiddenText } from "#components/ui/hidden-text";
import { IconButton } from "#components/ui/icon-button";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { SetupProgress } from "./setup-progress.ts";
import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { Command, Component, Renderer, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { calendarTimeZones } from "../calendar/calendar-time-zones.ts";
import { HouseholdTimeZoneApi } from "../services/api.ts";
import { HouseholdTimeZoneState, RefreshHouseholdTimeZone } from "./household-time-zone-scope.ts";
import { adminWriteError } from "./admin-error.ts";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Field } from "#components/ui/field";
import { Select } from "#components/ui/select";
import "./household-time-zone.css";

export const HouseholdTimeZoneSettingsMessage = UiSchema.TaggedEnum({
  PickedTimeZone: { timeZone: HouseholdTimeZone.fields.timeZone },
  SubmittedTimeZone: {},
  RetriedTimeZone: {},
  ReviewedCurrentTimeZone: { version: HouseholdTimeZone.fields.version },
  DiscardedTimeZone: {},
  RequestedRetry: {},
  SavedTimeZone: {},
  RejectedTimeZone: {},
  DeniedTimeZone: { reason: Schema.String },
  UnconfirmedTimeZone: {},
});

const Message = HouseholdTimeZoneSettingsMessage;

const SaveButton = Renderer.ref<HTMLButtonElement>("SaveHouseholdTimeZone");

const focusSave = HtmlCommand.focus(SaveButton, () => Component.noop);

const Phase = Schema.Literals(["editing", "saving", "saved", "conflict", "unconfirmed"]);

export class SaveHouseholdTimeZone extends Command.Service<SaveHouseholdTimeZone>()(
  "household/SaveTimeZone",
  {
    args: HouseholdTimeZone.fields,
    success: Message,
    invalidates: () => [GetHouseholdTimeZone],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      HouseholdTimeZoneApi,
      ({ householdTimeZone }) =>
        (payload) =>
          householdTimeZone.update({ payload }).pipe(
            Effect.timeout("6 seconds"),
            Effect.match({
              onSuccess: () => Message.SavedTimeZone(),
              onFailure: (error) => {
                const reason = adminWriteError(error);

                if (reason !== null) return Message.DeniedTimeZone({ reason });

                return Predicate.isTagged(error, "Conflict")
                  ? Message.RejectedTimeZone()
                  : Message.UnconfirmedTimeZone();
              },
            }),
          ),
    ),
  );
}

function editState(
  { saved, failed }: typeof HouseholdTimeZoneState.Type,
  draft: typeof HouseholdTimeZone.Type | null,
  phase: typeof Phase.Type,
) {
  const fresh = saved !== null && !failed;

  const exactResult =
    draft !== null && saved?.version === draft.version + 1 && saved.timeZone === draft.timeZone;

  const confirmed = phase === "unconfirmed" && exactResult;
  const changed = draft !== null && saved !== null && saved.version !== draft.version;
  const review = !confirmed && (changed || phase === "conflict");
  const busy = phase === "saving";
  const editable = saved !== null && !busy && (phase !== "unconfirmed" || confirmed);
  const canSave = fresh && editable && !review && draft !== null && phase === "editing";

  return { fresh, confirmed, review, busy, editable, canSave };
}

const isZoneChoice = Schema.is(HouseholdTimeZone.fields.timeZone);

export const HouseholdTimeZoneSettingsNoDeps = Html.component({
  name: "HouseholdTimeZoneSettings",
  props: Schema.Struct({
    ...HouseholdTimeZoneState.fields,
    headingLevel: Schema.optionalKey(Schema.Literal(3)),
  }),
  model: Schema.Struct({
    draft: Schema.NullOr(HouseholdTimeZone),
    phase: Phase,
    denial: Schema.NullOr(Schema.String),
  }),
  reads: {
    setup: {
      owner: SetupProgress,
      optional: true,
      report: ({ draft }) => (draft === null ? null : "zone"),
    },
  },
  message: Message,
  restore: false,
}).make({
  init: () => ({ draft: null, phase: "editing", denial: null }),
  subscriptions: ({ props, model }) => [
    editState(props, model.draft, model.phase).confirmed &&
      Subscription.make("confirmed-household-time-zone", Stream.succeed(Message.SavedTimeZone())),
  ],
  update: {
    PickedTimeZone: ($, { timeZone }) => {
      const { draft, phase } = $.model;
      const { saved } = $.props;

      return saved !== null && editState($.props, draft, phase).editable
        ? $.evolve({
            draft:
              saved.timeZone === timeZone
                ? null
                : { version: draft?.version ?? saved.version, timeZone },
            phase: "editing",
            denial: null,
          })
        : $.model;
    },
    SubmittedTimeZone: ($) => {
      const { draft, phase } = $.model;

      return draft !== null && editState($.props, draft, phase).canSave
        ? $.evolve({ phase: "saving", denial: null }).run(
            focusSave,
            SaveHouseholdTimeZone.make(draft).pipe(Command.afterRefetch("6 seconds")),
          )
        : $.model;
    },
    RetriedTimeZone: ($) => {
      const { draft, phase } = $.model;
      const { fresh, confirmed, review } = editState($.props, draft, phase);

      return draft !== null && phase === "unconfirmed" && fresh && !confirmed && !review
        ? $.evolve({ phase: "saving", denial: null }).run(
            focusSave,
            SaveHouseholdTimeZone.make(draft).pipe(Command.afterRefetch("6 seconds")),
          )
        : $.model;
    },
    ReviewedCurrentTimeZone: ($, { version }) => {
      const { draft, phase } = $.model;
      const { saved } = $.props;
      const { fresh, review } = editState($.props, draft, phase);

      return draft !== null &&
        saved?.version === version &&
        saved.version !== draft.version &&
        fresh &&
        review &&
        phase !== "saving"
        ? $.evolve({
            draft: draft.timeZone === saved.timeZone ? null : { ...draft, version },
            phase: "editing",
            denial: null,
          }).run(focusSave)
        : $.model;
    },
    DiscardedTimeZone: ($) =>
      $.model.phase === "saving"
        ? $.model
        : $.evolve({ draft: null, phase: "editing", denial: null }).run(focusSave),
    RequestedRetry: ($) => $.run(RefreshHouseholdTimeZone.make().pipe(Command.asNoop)),
    SavedTimeZone: ($) => $.evolve({ phase: "saved", draft: null }),
    DeniedTimeZone: ($, { reason }) => $.evolve({ phase: "editing", denial: reason }),
    RejectedTimeZone: ($) => $.evolve({ phase: "conflict" }),
    UnconfirmedTimeZone: ($) => $.evolve({ phase: "unconfirmed" }),
  },
  view: (h, { draft, phase, denial }) => {
    const { saved, deviceTimeZone, failed } = h.props;
    const { fresh, confirmed, review, busy, editable, canSave } = editState(h.props, draft, phase);
    const value = draft === null ? saved?.timeZone : draft.timeZone;
    const showChoice = draft !== null && !confirmed;
    const loading = !failed && saved === null;

    const description =
      "Choose one time zone for daily plans or use each device’s own. Dimming always follows the device clock.";

    const zoneLabel = (zone: string) =>
      h.span(zone.split(/(?<=[/_])/u).flatMap((part, index) => [index > 0 && h.wbr, part]));

    const zones = Array.from(
      new Set([
        ...calendarTimeZones(deviceTimeZone),
        ...(saved?.timeZone == null ? [] : [saved.timeZone]),
        ...(value == null ? [] : [value]),
      ]),
    );

    const options = [
      { value: "", label: "Use device time zone" },
      ...zones.map((zone) => ({ value: zone, label: zone })),
    ];

    const zoneField = Field(h, {
      key: "time-zone",
      label: "Time zone",
      hint: description,
      disabled: !editable,
      kind: "popup",
      control: (field) =>
        Select(h, {
          field,
          value: value ?? "",
          options,
          onSelect: (picked) => {
            const timeZone = picked === "" ? null : picked;

            return isZoneChoice(timeZone) ? Message.PickedTimeZone({ timeZone }) : undefined;
          },
        }),
    });

    const loadAlert = Alert(h, {
      tone: "warning",
      live: true,
      message: !failed
        ? undefined
        : saved === null
          ? "Couldn’t load the household time zone."
          : "Couldn’t refresh the household time zone. Showing the last known setting.",
      action: IconButton(h, {
        label: "Try again to load the household time zone",
        icon: refreshCw,
        onPress: Message.RequestedRetry(),
      }),
    });

    const denialAlert = Alert(h, { tone: "danger", live: true, message: denial ?? undefined });

    const reviewAlert = Alert(h, {
      tone: "danger",
      live: true,
      message:
        !busy && review
          ? "The household time zone changed. Review it above, then keep or discard your choice."
          : undefined,
    });

    const unconfirmedAlert = Alert(h, {
      tone: "danger",
      live: true,
      message:
        phase === "unconfirmed" && !confirmed && !review
          ? "Couldn’t confirm the save. Check the current setting or retry the same request."
          : undefined,
    });

    const keepButton =
      saved !== null &&
      review &&
      !busy &&
      saved.version !== draft?.version &&
      Button(h, {
        label: "Keep my choice",
        disabled: !fresh,
        onPress: Message.ReviewedCurrentTimeZone({ version: saved.version }),
      });

    const retrySaveButton =
      phase === "unconfirmed" &&
      !confirmed &&
      !review &&
      Button(h, { label: "Retry save", disabled: !fresh, onPress: Message.RetriedTimeZone() });

    const discardButton =
      draft !== null &&
      !confirmed &&
      !busy &&
      Button(h, { label: "Discard", onPress: Message.DiscardedTimeZone() });

    const saveButton = Button(h, {
      key: "save",
      label: "Save",
      accessibleLabel: "Save time zone",
      type: "submit",
      ref: SaveButton,
      pending: busy,
      disabled: !canSave,
    });

    const deviceZone = ["Current time zone on this device: ", zoneLabel(deviceTimeZone)];

    return Card(h, {
      title: "Household time zone",
      headingLevel: h.props.headingLevel,
      children: [
        failed && saved === null && Text(h, { tone: "muted", children: [description] }),
        saved !== null &&
          Text(h, {
            element: h.p.attr("role", "status"),
            tone: "muted",
            children:
              saved.timeZone === null
                ? deviceZone
                : ["Current household time zone: ", zoneLabel(saved.timeZone)],
          }),
        loading &&
          h.div
            .class("household-time-zone-reserve")
            .attr("aria-hidden", "true")
            .children(Text(h, { tone: "muted", children: deviceZone })),
        loading &&
          HiddenText(h, {
            element: h.p.attr("role", "status"),
            children: ["Loading household time zone…"],
          }),
        loadAlert,
        (saved !== null || loading) &&
          Stack(h, {
            element: h.form
              .attr("name", "household-time-zone")
              .on("submit", Message.SubmittedTimeZone()),
            children: [
              zoneField,
              showChoice &&
                Text(h, {
                  tone: "muted",
                  children:
                    value === null
                      ? ["Use this device’s time zone (", zoneLabel(deviceTimeZone), ")"]
                      : ["Selected: ", zoneLabel(value ?? "")],
                }),
              denialAlert,
              busy &&
                Text(h, {
                  element: h.p.attr("role", "status"),
                  tone: "muted",
                  children: ["Saving time zone…"],
                }),
              (phase === "saved" || confirmed) &&
                Text(h, {
                  element: h.p.attr("role", "status"),
                  tone: "muted",
                  children: ["Household time zone saved."],
                }),
              reviewAlert,
              unconfirmedAlert,
              Row(h, {
                justify: "end",
                gap: "small",
                children: [keepButton, retrySaveButton, discardButton, saveButton],
              }),
            ],
          }),
      ],
    });
  },
});

export const HouseholdTimeZoneSettings = HouseholdTimeZoneSettingsNoDeps.pipe(
  Component.provide(SaveHouseholdTimeZone.layer.pipe(Layer.provide(HouseholdTimeZoneApi.layer))),
);
