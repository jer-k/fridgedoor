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
import { Switch } from "effect/ui/kit";
import { DisplayClient } from "./display-preferences.ts";
import { DisplayScreensaverClient } from "./display-screensaver.ts";
import "./display-settings.css";
import "./screensaver-settings.css";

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
    const heading = h.id("heading");
    const description = h.id("description");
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

    const timing = (
      field: "idleSeconds" | "slideSeconds",
      label: string,
      min: number,
      max: number,
      invalid: boolean,
    ) =>
      h.div.class("display-settings-field screensaver-timing").children(
        h.label.attr("for", h.id(field)).children(label),
        h.input
          .attrs({
            id: h.id(field),
            type: "number",
            inputmode: "numeric",
            min: String(min),
            max: String(max),
            step: "1",
            required: "",
            "aria-describedby": h.id(field + "-hint"),
            "aria-invalid": invalid ? "true" : undefined,
          })
          .value(values[field])
          .disabled(!editable)
          .on("input", ({ value }) => Message.EditedScreensaver({ [field]: value })),
        h.span
          .attr("id", h.id(field + "-hint"))
          .children(
            invalid
              ? `Enter a whole number from ${min} to ${max} seconds.`
              : `${min}–${max} seconds`,
          ),
      );

    return h.section
      .class("settings-panel display-settings")
      .attr("aria-labelledby", heading)
      .children(
        h.h2.attr("id", heading).children("Photo screensaver"),
        h.p
          .attr("id", description)
          .children(
            "Show built-in demo images while this wall display is idle. The dim clock and idle return take priority.",
          ),
        h.form
          .class("screensaver-settings-form")
          .on("submit", Message.SubmittedScreensaver(), { preventDefault: true })
          .children(
            Switch(h, {
              props: { checked: values.enabled, disabled: !editable },
              onToggle: ({ checked }) => Message.EditedScreensaver({ enabled: checked }),
              view: (parts) =>
                parts
                  .root(h.button.class("display-settings-switch"))
                  .attr("aria-describedby", description)
                  .children("Enable demo slideshow", parts.thumb(h.span)),
            }),
            h.div
              .class("screensaver-settings-timings")
              .children(
                timing("idleSeconds", "Start after (seconds)", 120, 3600, invalidIdle),
                timing("slideSeconds", "Change every (seconds)", 10, 120, invalidSlide),
              ),
            !saving &&
              conflict &&
              h.div.class("screensaver-settings-feedback").children(
                h.p
                  .attr("role", "alert")
                  .children(
                    latest === null
                      ? "Screensaver settings changed elsewhere. Reload the saved settings to review your changes."
                      : `Screensaver settings changed elsewhere. Saved slideshow: ${latest.enabled ? "on" : "off"}, starts after ${latest.idleSeconds} seconds, changes every ${latest.slideSeconds} seconds.`,
                  ),
                latest === null
                  ? h.button
                      .class("display-settings-switch")
                      .attr("type", "button")
                      .disabled(readWaiting(result))
                      .on("click", Message.RequestedRefresh())
                      .children("Reload saved settings")
                  : h.div.class("screensaver-settings-actions").children(
                      h.button
                        .class("display-settings-switch")
                        .attr("type", "button")
                        .on("click", Message.ClickedUseSaved({ version: latest.version }))
                        .children("Use saved settings"),
                      h.button
                        .class("display-settings-switch")
                        .attr("type", "button")
                        .on("click", Message.ClickedKeepDraft({ version: latest.version }))
                        .children("Keep my changes"),
                    ),
              ),
            h.div.class("screensaver-settings-actions").children(
              h.button
                .ref(SaveButton)
                .class("display-settings-switch screensaver-settings-save")
                .attr("type", "submit")
                .attr(
                  "aria-disabled",
                  !editable || draft === null || conflict || invalidIdle || invalidSlide
                    ? "true"
                    : undefined,
                )
                .children("Save screensaver"),
              draft !== null &&
                !saving &&
                (!conflict || latest === null) &&
                h.button
                  .class("display-settings-switch")
                  .attr("type", "button")
                  .on("click", Message.ClickedDiscardDraft())
                  .children("Discard changes"),
            ),
          ),
        saving && h.p.attr("role", "status").children("Saving screensaver…"),
        issue === "unconfirmed" &&
          h.p
            .attr("role", "alert")
            .children("Couldn’t confirm the save. Your changes are still here."),
        h.props.unavailable
          ? h.p
              .attr("role", "alert")
              .children("Allow site storage in this browser and reload Settings.")
          : AsyncResult.match(result, {
              onInitial: () => h.p.attr("role", "status").children("Loading screensaver settings…"),
              onSuccess: () => null,
              onFailure: () =>
                conflict && latest === null
                  ? null
                  : h.div
                      .class("screensaver-settings-feedback")
                      .children(
                        h.p
                          .attr("role", "alert")
                          .children("Couldn’t load the saved screensaver settings."),
                        h.button
                          .class("display-settings-switch")
                          .attr("type", "button")
                          .disabled(readWaiting(result))
                          .on("click", Message.RequestedRefresh())
                          .children("Retry loading screensaver"),
                      ),
            }),
      );
  },
});

export const ScreensaverSettings = ScreensaverSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetDisplayScreensaver.layer, SaveScreensaver.layer).pipe(
      Layer.provide(DisplayScreensaverClient.layer),
    ),
  ),
);
