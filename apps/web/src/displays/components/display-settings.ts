import { GetDisplay } from "../queries/get-display.ts";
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
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { HiddenText } from "#components/ui/hidden-text";
import { Text } from "#components/ui/text";
import { Field } from "#components/ui/field";
import { Select, type SelectOption } from "#components/ui/select";
import { Switch } from "#components/ui/switch";
import { DisplayClient } from "../services/display-preferences.ts";
import { wallIdleMinutes } from "../services/wall-idle-preference.ts";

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

const launchNames = {
  today: "Today",
  calendar: "Calendar",
  tasks: "Tasks",
} satisfies Record<typeof DisplayLaunch.Type, string>;

const launchOptions = DisplayLaunch.literals.map((value) => ({ value, label: launchNames[value] }));

const densityOptions: ReadonlyArray<SelectOption<typeof DisplayDensity.Type>> = [
  { value: "standard", label: "Standard" },
  { value: "wall", label: "Wall" },
];

const saveProblems = {
  conflict: "This display changed elsewhere. Review the current settings and try again.",
  unconfirmed: "Couldn’t confirm the save. Try again when connected.",
} satisfies Record<typeof Issue.Type, string>;

export const DisplaySettingsNoDeps = Html.component({
  name: "DisplaySettings",
  props: Schema.Struct({ id: Schema.NullOr(DisplayId) }),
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
    const result = h.queries.display;
    const display = AsyncResult.getOrElse(result, () => null);
    const { launch, density, wallIdleReturn } = pending ?? display ?? defaultDisplayDetails;
    const id = display?.id ?? h.props.id;
    const disabled = !AsyncResult.isSuccess(result) || pending !== null;

    const saveProblem = issue === null ? undefined : saveProblems[issue];

    const loadProblem = AsyncResult.match(result, {
      onInitial: () => undefined,
      onSuccess: () => undefined,
      onFailure: ({ cause }) => {
        const storage = Cause.findErrorOption(cause);

        return Option.isSome(storage) && storage.value.reason === "storage"
          ? "Display preferences are unavailable in this browser."
          : "Couldn’t load display preferences.";
      },
    });

    const launchField = Field(h, {
      key: "launch",
      label: "Open from home",
      disabled,
      kind: "popup",
      control: (field) =>
        Select(h, {
          field,
          value: launch,
          options: launchOptions,
          onSelect: (value) => Message.ChangedPreference({ launch: value }),
        }),
    });

    const densityField = Field(h, {
      key: "density",
      label: "Home layout",
      disabled,
      kind: "popup",
      control: (field) =>
        Select(h, {
          field,
          value: density,
          options: densityOptions,
          onSelect: (value) => Message.ChangedPreference({ density: value }),
        }),
    });

    const idleField = Field(h, {
      key: "wall-idle",
      label: "Return to Today when idle",
      hint: `On this device, wall mode returns from Calendar, Tasks, Lists or Meals to Today after ${wallIdleMinutes} minutes of inactivity. During scheduled hours, the dim clock takes priority.`,
      disabled,
      kind: "switch",
      control: (field) =>
        Switch(h, {
          field,
          checked: wallIdleReturn,
          onToggle: (checked) => Message.ChangedPreference({ wallIdleReturn: checked }),
        }),
    });

    const saveAlert = Alert(h, { tone: "danger", live: true, message: saveProblem });

    const loadAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: loadProblem,
      action: Button(h, {
        label: "Try again",
        accessibleLabel: "Try again to load display preferences",
        onPress: Message.ClickedRetry(),
      }),
    });

    return Card(h, {
      title: "Display",
      headingLevel: 3,
      children: [
        launchField,
        densityField,
        idleField,
        id !== null &&
          Text(h, {
            tone: "muted",
            children: [
              "Display ID ",
              Text(h, { element: h.code, tone: "muted", size: "caption", children: [id] }),
            ],
          }),
        pending !== null &&
          Text(h, {
            tone: "muted",
            element: h.p.attr("aria-live", "polite"),
            children: ["Saving display preferences…"],
          }),
        saveAlert,
        HiddenText(h, {
          element: h.p.attr("role", "status"),
          children: [AsyncResult.isInitial(result) && "Loading display preferences…"],
        }),
        loadAlert,
      ],
    });
  },
});

export const DisplaySettings = DisplaySettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetDisplay.layer, RefreshDisplay.layer, SaveDisplay.layer).pipe(
      Layer.provideMerge(DisplayClient.layer),
    ),
  ),
);
