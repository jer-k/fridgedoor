import { readWaiting } from "#queries/retry-failed-read";
import { GetDisplayScreensaver } from "#queries/get-display-screensaver";
import {
  DisplayId,
  DisplayScreensaver,
  DisplayScreensaverWrite,
  defaultDisplayScreensaver,
} from "@fridgedoor/domain/displays";
import { Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Renderer, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { HiddenText } from "#components/ui/hidden-text";
import { Field } from "#components/ui/field";
import { NumberInput } from "#components/ui/number-input";
import { Switch } from "#components/ui/switch";
import { DisplayClient } from "./display-preferences.ts";
import { DisplayScreensaverClient } from "./display-screensaver.ts";
import "./display-settings.css";

const { version, enabled, idleSeconds, slideSeconds } = DisplayScreensaverWrite.fields;

const Draft = Schema.Struct({
  version,
  enabled,
  idleSeconds: Schema.String,
  slideSeconds: Schema.String,
});

const Issue = Schema.Literals(["conflict", "unconfirmed"]);

export const ScreensaverMessage = UiSchema.TaggedEnum({
  EditedScreensaver: {
    enabled: Schema.optionalKey(enabled),
    idleSeconds: Schema.optionalKey(Schema.String),
    slideSeconds: Schema.optionalKey(Schema.String),
  },
  SubmittedScreensaver: {},
  ReceivedScreensaver: {},
  RequestedRefresh: {},
  ClickedDiscardDraft: {},
  ClickedUseSaved: { version },
  ClickedKeepDraft: { version },
  FinishedSave: { saved: Schema.NullOr(DisplayScreensaver), issue: Schema.NullOr(Issue) },
});

const Message = ScreensaverMessage;

const SaveButton = Renderer.ref<HTMLButtonElement>("SaveScreensaverButton");

const focusSave = HtmlCommand.focus(SaveButton, () => Component.noop);

export class SaveScreensaver extends Command.Service<SaveScreensaver>()("display/SaveScreensaver", {
  args: { id: DisplayId, payload: DisplayScreensaverWrite },
  success: Message.cases.FinishedSave,
  invalidates: ({ id }) => [GetDisplayScreensaver.entry({ id })],
  writes: ({ saved }) =>
    saved === null ? [] : [GetDisplayScreensaver.set({ id: saved.id }, saved)],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DisplayScreensaverClient,
      ({ save }) =>
        ({ id, payload }) =>
          save(id, payload).pipe(
            Effect.match({
              onSuccess: (saved) => Message.FinishedSave({ saved, issue: null }),
              onFailure: (error) =>
                Message.FinishedSave({
                  saved: null,
                  issue: Predicate.isTagged("Conflict")(error) ? "conflict" : "unconfirmed",
                }),
            }),
          ),
    ),
  );
}

const RefreshScreensaver = Command.make(
  "display/RefreshScreensaver",
  { args: { id: DisplayId } },
  ({ id }) => GetDisplayScreensaver.invalidate({ id }),
);

const validIdle = Schema.is(idleSeconds);

const validSlide = Schema.is(slideSeconds);

const validWrite = Schema.is(DisplayScreensaverWrite);

function choices(settings: typeof DisplayScreensaverWrite.Type): typeof Draft.Type {
  return {
    version: settings.version,
    enabled: settings.enabled,
    idleSeconds: String(settings.idleSeconds),
    slideSeconds: String(settings.slideSeconds),
  };
}

function toWrite(draft: typeof Draft.Type) {
  return {
    ...draft,
    idleSeconds: Number(draft.idleSeconds),
    slideSeconds: Number(draft.slideSeconds),
  };
}

function matches(draft: typeof Draft.Type, saved: typeof DisplayScreensaver.Type) {
  const payload = toWrite(draft);

  return (
    payload.enabled === saved.enabled &&
    payload.idleSeconds === saved.idleSeconds &&
    payload.slideSeconds === saved.slideSeconds
  );
}

const displayChanges = Stream.unwrap(
  Effect.map(
    Effect.serviceOption(DisplayClient),
    Option.match({ onNone: () => Stream.empty, onSome: ({ changes }) => changes }),
  ),
).pipe(Stream.as(Message.RequestedRefresh()));

export const ScreensaverSettingsNoDeps = Html.component({
  name: "ScreensaverSettings",
  props: Schema.Struct({ id: Schema.NullOr(DisplayId), unavailable: Schema.Boolean }),
  model: Schema.Struct({
    draft: Schema.NullOr(Draft),
    saving: Schema.Boolean,
    issue: Schema.NullOr(Issue),
  }),
  message: Message,
  restore: false,
  queries: {
    screensaver: {
      query: GetDisplayScreensaver,
      args: ({ props }) => (props.id === null ? undefined : { id: props.id }),
      dropPrevious: true,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting
          ? Message.ReceivedScreensaver()
          : undefined,
    },
  },
}).make({
  init: () => ({ draft: null, saving: false, issue: null }),
  subscriptions: ({ props }) => [
    props.id !== null &&
      Subscription.make("DisplayScreensaverChanges", props.id, () => displayChanges),
  ],
  update: {
    RequestedRefresh: ($) =>
      $.props.id === null
        ? $.model
        : $.run(RefreshScreensaver.make({ id: $.props.id }).pipe(Command.asNoop)),
    ReceivedScreensaver: ($) => {
      const { draft, saving } = $.model;
      const result = $.queries.screensaver;

      return !saving &&
        draft !== null &&
        AsyncResult.isSuccess(result) &&
        matches(draft, result.value)
        ? $.evolve({ draft: null, issue: null })
        : $.model;
    },
    EditedScreensaver: ($, { enabled, idleSeconds, slideSeconds }) => {
      const { draft, saving, issue } = $.model;
      const saved = AsyncResult.getOrElse($.queries.screensaver, () => null);

      if (saving || saved === null) return $.model;

      const current = draft ?? choices(saved);

      const next = {
        ...current,
        enabled: enabled ?? current.enabled,
        idleSeconds: idleSeconds ?? current.idleSeconds,
        slideSeconds: slideSeconds ?? current.slideSeconds,
      };

      return matches(next, saved)
        ? $.evolve({ draft: null, issue: null })
        : $.evolve({ draft: next, issue });
    },
    SubmittedScreensaver: ($) => {
      const { draft, saving, issue } = $.model;
      const saved = AsyncResult.getOrElse($.queries.screensaver, () => null);

      if (
        saving ||
        draft === null ||
        issue === "conflict" ||
        saved === null ||
        saved.id !== $.props.id ||
        saved.version !== draft.version ||
        matches(draft, saved)
      )
        return $.model;

      const payload = toWrite(draft);

      return validWrite(payload)
        ? $.evolve({ saving: true, issue: null }).run(
            focusSave,
            SaveScreensaver.make({ id: saved.id, payload }),
          )
        : $.model;
    },
    ClickedDiscardDraft: ($) =>
      $.model.saving ? $.model : $.evolve({ draft: null, issue: null }).run(focusSave),
    ClickedUseSaved: ($, { version }) => {
      const saved = AsyncResult.getOrElse($.queries.screensaver, () => null);

      return !$.model.saving && saved?.id === $.props.id && saved.version === version
        ? $.evolve({ draft: null, issue: null }).run(focusSave)
        : $.model;
    },
    ClickedKeepDraft: ($, { version }) => {
      const { draft, saving } = $.model;
      const saved = AsyncResult.getOrElse($.queries.screensaver, () => null);

      return !saving &&
        draft !== null &&
        saved?.id === $.props.id &&
        saved.version === version &&
        version !== draft.version
        ? $.evolve({ draft: { ...draft, version }, issue: null }).run(focusSave)
        : $.model;
    },
    FinishedSave: ($, { saved, issue }) => {
      const result = $.queries.screensaver;
      const confirmed = saved ?? (AsyncResult.isSuccess(result) ? result.value : null);
      const draft = $.model.draft;

      return saved !== null || (confirmed !== null && draft !== null && matches(draft, confirmed))
        ? $.evolve({ saving: false, issue: null, draft: null })
        : $.evolve({ saving: false, issue });
    },
  },
  view: (h, { draft: pending, saving, issue }) => {
    const result = h.queries.screensaver;
    const saved = AsyncResult.getOrElse(result, () => null);
    const draft = pending !== null && (saved === null || !matches(pending, saved)) ? pending : null;
    const values = draft ?? choices(saved ?? { version: 0, ...defaultDisplayScreensaver });
    const editable = !saving && saved !== null;

    const conflict =
      draft !== null &&
      (issue === "conflict" || (saved !== null && draft.version !== saved.version));

    const latest =
      draft !== null && saved !== null && draft.version !== saved.version ? saved : null;

    const invalidIdle = !validIdle(Number(values.idleSeconds));
    const invalidSlide = !validSlide(Number(values.slideSeconds));

    const enabledField = Field(h, {
      key: "enabled",
      label: "Enable demo slideshow",
      hint: "Show built-in demo images while this wall display is idle. The dim clock and idle return take priority.",
      disabled: !editable,
      kind: "switch",
      control: (field) =>
        Switch(h, {
          field,
          checked: values.enabled,
          onToggle: (checked) => Message.EditedScreensaver({ enabled: checked }),
        }),
    });

    const timing = (
      key: "idleSeconds" | "slideSeconds",
      label: string,
      min: number,
      max: number,
      invalid: boolean,
    ) =>
      Field(h, {
        key,
        label,
        hint: `${min}–${max} seconds`,
        error: invalid ? `Enter a whole number from ${min} to ${max} seconds.` : undefined,
        disabled: !editable,
        control: (field) =>
          NumberInput(h, {
            field,
            value: values[key] === "" ? null : Number(values[key]),
            min,
            max,
            required: true,
            onChange: (value) =>
              Message.EditedScreensaver({ [key]: value === null ? "" : String(value) }),
          }),
      });

    const idleField = timing("idleSeconds", "Start after (seconds)", 120, 3600, invalidIdle);
    const slideField = timing("slideSeconds", "Change every (seconds)", 10, 120, invalidSlide);

    const reloadButton = Button(h, {
      label: "Reload",
      accessibleLabel: "Reload saved settings",
      disabled: readWaiting(result),
      onPress: Message.RequestedRefresh(),
    });

    const conflictAlert = Alert(h, {
      tone: "danger",
      live: true,
      message:
        saving || !conflict
          ? undefined
          : latest === null
            ? "Screensaver settings changed elsewhere. Reload the saved settings to review your changes."
            : `Screensaver settings changed elsewhere. Saved slideshow: ${latest.enabled ? "on" : "off"}, starts after ${latest.idleSeconds} seconds, changes every ${latest.slideSeconds} seconds.`,
      action: latest === null ? reloadButton : undefined,
    });

    const useSavedButton =
      latest !== null &&
      Button(h, {
        key: "use-saved",
        label: "Use saved",
        accessibleLabel: "Use saved settings",
        onPress: Message.ClickedUseSaved({ version: latest.version }),
      });

    const keepButton =
      latest !== null &&
      Button(h, {
        key: "keep",
        label: "Keep my changes",
        onPress: Message.ClickedKeepDraft({ version: latest.version }),
      });

    const saveButton = Button(h, {
      key: "save",
      label: "Save",
      accessibleLabel: "Save screensaver",
      type: "submit",
      ref: SaveButton,
      pending: saving,
      disabled: !editable || draft === null || conflict || invalidIdle || invalidSlide,
    });

    const discardButton =
      (!conflict || latest === null) &&
      Button(h, {
        key: "discard",
        disabled: draft === null || saving,
        variant: "quiet",
        label: "Discard",
        accessibleLabel: "Discard changes",
        onPress: Message.ClickedDiscardDraft(),
      });

    const unconfirmedAlert = Alert(h, {
      tone: "danger",
      live: true,
      message:
        issue === "unconfirmed"
          ? "Couldn’t confirm the save. Your changes are still here."
          : undefined,
    });

    const retryButton = Button(h, {
      label: "Try again",
      accessibleLabel: "Try again to load the screensaver settings",
      disabled: readWaiting(result),
      onPress: Message.RequestedRefresh(),
    });

    const loadProblem = h.props.unavailable
      ? "Allow site storage in this browser and reload Settings."
      : AsyncResult.isFailure(result) && !(conflict && latest === null)
        ? "Couldn’t load the saved screensaver settings."
        : undefined;

    const loadAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: loadProblem,
      action: h.props.unavailable ? undefined : retryButton,
    });

    const form = Stack(h, {
      element: h.form.on("submit", Message.SubmittedScreensaver(), { preventDefault: true }),
      children: [
        enabledField,
        h.div.class("screensaver-settings-timings").children(idleField, slideField),
        conflictAlert,
        !saving &&
          latest !== null &&
          Row(h, {
            element: h.div.key("conflict"),
            justify: "end",
            children: [useSavedButton, keepButton],
          }),
        Row(h, {
          element: h.div.key("actions"),
          justify: "end",
          children: [discardButton, saveButton],
        }),
      ],
    });

    return Card(h, {
      title: "Photo screensaver",
      headingLevel: 3,
      children: [
        form,
        HiddenText(h, {
          element: h.p.attr("role", "status"),
          children: [
            saving
              ? "Saving screensaver…"
              : AsyncResult.isInitial(result) &&
                !h.props.unavailable &&
                "Loading screensaver settings…",
          ],
        }),
        unconfirmedAlert,
        loadAlert,
      ],
    });
  },
});

export const ScreensaverSettings = ScreensaverSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetDisplayScreensaver.layer, SaveScreensaver.layer).pipe(
      Layer.provide(DisplayScreensaverClient.layer),
    ),
  ),
);
