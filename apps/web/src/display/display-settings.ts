import { GetDisplay } from "#queries/get-display";
import {
  DisplayDensity,
  DisplayId,
  DisplayLaunch,
  DisplayWrite,
  defaultDisplayDetails,
} from "@fridgedoor/domain/displays";
import { Cause, Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Switch } from "effect/ui/kit";
import { DisplayClient } from "./display-preferences.ts";
import { wallIdleMinutes } from "./wall-idle-preference.ts";
import "./display-settings.css";

const Issue = Schema.Literals(["conflict", "unconfirmed"]);

const Message = UiSchema.TaggedEnum({
  ChangedPreference: {
    launch: Schema.optional(DisplayLaunch),
    density: Schema.optional(DisplayDensity),
    wallIdleReturn: Schema.optional(Schema.Boolean),
  },
  ReceivedChange: {},
  ClickedRetry: {},
  FinishedSave: { issue: Schema.NullOr(Issue) },
});

class RefreshDisplay extends Command.Service<RefreshDisplay>()("display/RefreshDisplay", {
  args: {},
  invalidates: () => [GetDisplay],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class SaveDisplay extends Command.Service<SaveDisplay>()("display/SaveDisplay", {
  args: { id: DisplayId, payload: DisplayWrite },
  success: Message,
  invalidates: () => [GetDisplay],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DisplayClient,
      (client) =>
        ({ id, payload }) =>
          client.save(id, payload).pipe(
            Effect.match({
              onSuccess: () => Message.FinishedSave({ issue: null }),
              onFailure: (error) =>
                Message.FinishedSave({
                  issue: Predicate.isTagged("Conflict")(error) ? "conflict" : "unconfirmed",
                }),
            }),
          ),
    ),
  );
}

const isLaunch = Schema.is(DisplayLaunch);

const isDensity = Schema.is(DisplayDensity);

const launchNames = {
  today: "Today",
  calendar: "Calendar",
  tasks: "Tasks",
} satisfies Record<typeof DisplayLaunch.Type, string>;

export const DisplaySettingsNoDeps = Html.component({
  name: "DisplaySettings",
  model: Schema.Struct({
    pending: Schema.NullOr(DisplayWrite),
    issue: Schema.NullOr(Issue),
  }),
  message: Message,
  restore: false,
  queries: { display: { query: GetDisplay, args: () => ({}) } },
}).make({
  init: () => ({ pending: null, issue: null }),
  subscriptions: () => [
    Subscription.make(
      "DisplayChanged",
      Stream.unwrap(Effect.map(DisplayClient, (client) => client.changes)).pipe(
        Stream.as(Message.ReceivedChange()),
      ),
    ),
  ],
  update: {
    ChangedPreference: ($, { launch, density, wallIdleReturn }) => {
      const display = $.queries.display;

      if ($.model.pending !== null || !AsyncResult.isSuccess(display)) return $.model;

      const { id, ...details } = display.value;

      const payload = {
        version: details.version,
        launch: launch ?? details.launch,
        density: density ?? details.density,
        wallIdleReturn: wallIdleReturn ?? details.wallIdleReturn,
      };

      return $.evolve({ pending: payload, issue: null }).run(
        SaveDisplay.make({ id, payload }).pipe(Command.afterRefetch("3 seconds")),
      );
    },
    ReceivedChange: ($) => $.run(RefreshDisplay.make({})),
    ClickedRetry: ($) => $.run(RefreshDisplay.make({})),
    FinishedSave: ($, { issue }) => $.evolve({ pending: null, issue }),
  },
  view: (h, { pending, issue }) => {
    const heading = h.id("heading");
    const description = h.id("idle");
    const result = h.queries.display;
    const display = AsyncResult.getOrElse(result, () => null);
    const { launch, density, wallIdleReturn } = pending ?? display ?? defaultDisplayDetails;
    const disabled = !AsyncResult.isSuccess(result) || pending !== null;

    return h.section
      .class("settings-panel display-settings")
      .attr("aria-labelledby", heading)
      .children(
        h.h2.attr("id", heading).children("Display"),
        h.label.class("display-settings-field").children(
          "Open from home",
          h.select
            .value(launch)
            .disabled(disabled)
            .on("change", ({ value }) =>
              isLaunch(value) ? Message.ChangedPreference({ launch: value }) : undefined,
            )
            .children(
              DisplayLaunch.literals.map((choice) =>
                h.option.attr("value", choice).children(launchNames[choice]),
              ),
            ),
        ),
        h.label.class("display-settings-field").children(
          "Home layout",
          h.select
            .value(density)
            .disabled(disabled)
            .on("change", ({ value }) =>
              isDensity(value) ? Message.ChangedPreference({ density: value }) : undefined,
            )
            .children(
              h.option.attr("value", "standard").children("Standard"),
              h.option.attr("value", "wall").children("Wall"),
            ),
        ),
        Switch(h, {
          props: { checked: wallIdleReturn, disabled },
          onToggle: ({ checked }) => Message.ChangedPreference({ wallIdleReturn: checked }),
          view: (parts) =>
            parts
              .root(h.button.class("display-settings-switch"))
              .attr("aria-describedby", description)
              .children("Return to Today when idle", parts.thumb(h.span)),
        }),
        h.p
          .attr("id", description)
          .children(
            `On this device, wall mode returns from Calendar, Tasks, Lists or Meals to Today after ${wallIdleMinutes} minutes of inactivity. During scheduled hours, the dim clock takes priority.`,
          ),
        display !== null &&
          h.p.class("display-settings-id").children("Display ID ", h.code(display.id)),
        pending !== null && h.p.attr("aria-live", "polite").children("Saving display preferences…"),
        issue !== null &&
          h.p
            .attr("role", "alert")
            .children(
              issue === "conflict"
                ? "This display changed elsewhere. Review the current settings and try again."
                : "Couldn’t confirm the save. Try again when connected.",
            ),
        AsyncResult.match(result, {
          onInitial: () => h.p("Loading display preferences…"),
          onSuccess: () => null,
          onFailure: ({ cause }) => {
            const storage = Cause.findErrorOption(cause);

            return h.div.children(
              h.p
                .attr("role", "alert")
                .children(
                  Option.isSome(storage) && storage.value.reason === "storage"
                    ? "Display preferences are unavailable in this browser."
                    : "Couldn’t load display preferences.",
                ),
              h.button
                .class("display-settings-switch")
                .on("click", Message.ClickedRetry())
                .children("Retry"),
            );
          },
        }),
      );
  },
});

export const DisplaySettings = DisplaySettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetDisplay.layer, RefreshDisplay.layer, SaveDisplay.layer).pipe(
      Layer.provideMerge(DisplayClient.layer),
    ),
  ),
);
