import { Match, Predicate, Schema } from "effect";
import type { MessageLog } from "effect/ui";
import type { Observation } from "everystate";

const Overlay = Schema.NullOr(Schema.Literals(["night", "screensaver"]));

export const FinishedIdleCheck = Schema.TaggedStruct("FinishedIdleCheck", {
  key: Schema.String,
  overlay: Overlay,
  checkedAt: Schema.NullOr(Schema.Finite),
});

const Availability = Schema.Struct({
  href: Schema.String,
  visible: Schema.Boolean,
  unblocked: Schema.Boolean,
  returnToToday: Schema.Boolean,
  schedule: Schema.NullOr(Schema.Struct({ enabled: Schema.Boolean })),
  screensaver: Schema.NullOr(Schema.Struct({ enabled: Schema.Boolean })),
  timersClear: Schema.Boolean,
});

const Model = Schema.Struct({
  availability: Schema.NullOr(Availability),
  window: Schema.NullOr(Schema.Struct({ active: Schema.Boolean })),
  overlay: Overlay,
  checking: Schema.Boolean,
});

const Message = Schema.Union([
  Schema.TaggedStruct("ObservedAvailability", Availability.fields),
  Schema.TaggedStruct("SampledNightWindow", { active: Schema.Boolean }),
  Schema.TaggedStruct("BecameIdle", { key: Schema.String }),
  FinishedIdleCheck,
  Schema.TaggedStruct("WokeDisplay", {}),
]);

const decodeModel = Schema.decodeUnknownSync(Model);

const decodeMessage = Schema.decodeUnknownSync(Message);

const decodeRoute = Schema.decodeUnknownSync(
  Schema.Struct({
    route: Schema.Struct({ _tag: Schema.Literals(["Tasks", "Today", "Settings"]) }),
  }),
);

const emptyAvailability = {
  page: "none",
  held: false,
  visible: false,
  unblocked: false,
  returning: false,
  schedule: "missing",
  photos: false,
  timersClear: false,
};

function availabilityOf(availability: typeof Availability.Type | null, held: boolean) {
  if (availability === null) return emptyAvailability;

  const { href, visible, unblocked, returnToToday, schedule, screensaver, timersClear } =
    availability;

  const page = href.split("?")[0]?.slice(1);

  if (page !== "tasks" && page !== "today") throw new Error(`Unsupported wall page ${href}`);

  return {
    page,
    held: held && (returnToToday || schedule?.enabled === true || screensaver?.enabled === true),
    visible,
    unblocked,
    returning: returnToToday,
    schedule: schedule === null ? "missing" : schedule.enabled ? "on" : "off",
    photos: screensaver?.enabled === true,
    timersClear,
  };
}

function stateOf({ availability, window, overlay, checking }: typeof Model.Type, held: boolean) {
  return {
    availability: availabilityOf(availability, held),
    window: window === null ? "none" : window.active ? "night" : "day",
    overlay: overlay ?? "none",
    checking,
  };
}

/**
 * Convert observed post-update WallIdleReturn models to the model-checker's JSON Lines.
 * The conform run settles ordinary Commands before the next input, so the Command body
 * and its result are consecutive. Late deliveries are driven explicitly by the replays.
 */
export function wallIdleTrace(frames: readonly MessageLog.WireEntry[]) {
  const observations: Observation[] = [];

  let held = false;

  for (const frame of frames) {
    if (
      "component" in frame &&
      frame.component === "WallHold" &&
      (Predicate.isTagged(frame, "Mounted") || Predicate.isTagged(frame, "Update"))
    ) {
      held = Schema.decodeUnknownSync(Schema.Boolean)(frame.model);
    }

    if (Predicate.isTagged(frame, "Update") && frame.component === "VerificationWall") {
      const location = decodeRoute({ route: frame.model }).route._tag.toLowerCase();
      observations.push({ action: "ExternalNavigation", params: [location], state: { location } });
    }

    if (!("component" in frame) || frame.component !== "WallIdleReturn") continue;

    if (Predicate.isTagged(frame, "Mounted")) {
      const route = decodeRoute(frame.props).route._tag.toLowerCase();
      observations.push({ state: { ...stateOf(decodeModel(frame.model), held), route } });
    }

    if (Predicate.isTagged(frame, "PropsChanged")) {
      const route = decodeRoute(frame.props).route._tag.toLowerCase();
      observations.push({ action: "ChangedRoute", params: [route], state: { route } });
    }

    if (!Predicate.isTagged(frame, "Update")) continue;

    const message = decodeMessage(frame.message);
    const state = stateOf(decodeModel(frame.model), held);

    const steps = Match.value(message).pipe(
      Match.tagsExhaustive({
        ObservedAvailability: (report): Observation[] => [
          { action: report._tag, params: [availabilityOf(report, held)], state },
        ],
        SampledNightWindow: (sample): Observation[] => [
          { action: sample._tag, params: [sample.active ? "night" : "day"], state },
        ],
        FinishedIdleCheck: ({ _tag, overlay }): Observation[] => {
          if (!Predicate.isTagged(frame.source, "Command"))
            throw new Error("Conformance expects results from the mounted CheckWallIdle Command");

          return [
            { action: "CheckWallIdle" },
            { action: _tag, params: [overlay ?? "none"], state },
          ];
        },
        BecameIdle: ({ _tag }): Observation[] => [{ action: _tag, state }],
        WokeDisplay: ({ _tag }): Observation[] => [{ action: _tag, state }],
      }),
    );

    observations.push(...steps);
  }

  return observations.map((observation) => JSON.stringify(observation)).join("\n");
}
