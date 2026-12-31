import { GetHouseholdTimeZone } from "#household/queries/get-household-time-zone";
import type { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Effect, Layer, Schema, Stream } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { HouseholdTimeZoneScope } from "#household/components/household-time-zone-scope";
import {
  HouseholdTimeZoneSettingsMessage as Message,
  HouseholdTimeZoneSettingsNoDeps,
  SaveHouseholdTimeZone,
} from "#household/components/household-time-zone-settings";
import { HouseholdChanges } from "#household-changes/services/household-changes";

export const TimeZoneExample = Html.component({
  name: "HouseholdTimeZoneExample",
  props: Schema.Struct({
    density: Schema.optional(Schema.Literal("wall")),
    observeZone: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    HouseholdTimeZoneScope(h, {
      view: ({ state, timeZone }) =>
        h.div
          .class("settings-page")
          .attr("data-density", h.props.density)
          .children(
            h.props.observeZone &&
              h.output.attr("aria-label", "Effective zone").children(timeZone ?? "paused"),
            HouseholdTimeZoneSettingsNoDeps(h, { props: state }),
          ),
    }),
});

export function timeZoneFixture(initial: HouseholdTimeZone | null) {
  let saved = initial;
  const writes: Array<HouseholdTimeZone> = [];
  let lostResponse = false;

  return {
    writes,
    set: (value: HouseholdTimeZone | null) => {
      saved = value;
    },
    loseNextResponse: () => {
      lostResponse = true;
    },
    layer: Layer.mergeAll(
      GetHouseholdTimeZone.toLayer(() =>
        Effect.suspend(() =>
          saved === null ? Effect.fail("unavailable" as const) : Effect.succeed(saved),
        ),
      ),
      SaveHouseholdTimeZone.toLayer((write) =>
        Effect.sync(() => {
          writes.push(write);

          if (saved === null || saved.version !== write.version) return Message.RejectedTimeZone();
          saved = { timeZone: write.timeZone, version: write.version + 1 };

          if (lostResponse) {
            lostResponse = false;

            return Message.UnconfirmedTimeZone();
          }

          return Message.SavedTimeZone();
        }),
      ),
    ),
  };
}

const fixture = (setting: HouseholdTimeZone | null) =>
  Layer.suspend(() =>
    Layer.mergeAll(timeZoneFixture(setting).layer, Layer.succeed(HouseholdChanges, Stream.never)),
  );

export const HouseholdTimeZoneCases = Case.make(TimeZoneExample, {
  Device: { props: {}, layer: fixture({ timeZone: null, version: 0 }) },
  Configured: { props: {}, layer: fixture({ timeZone: "America/Los_Angeles", version: 1 }) },
  Unavailable: { props: {}, layer: fixture(null) },
});
