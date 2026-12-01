import type { MessageLog } from "@effect/ui";
import { Match, Schema } from "effect";
import type { Observation } from "everystate";
import {
  CarouselEvents,
  CarouselMessage,
  CarouselProps,
  RotationHold,
} from "../src/carousel-state.ts";

/** An encoded Wire frame, or a viewport input that has no Wire frame of its own. */
export type RotationTraceEntry = MessageLog.WireEntry | { readonly environment: Observation };

const decodeProps = Schema.decodeUnknownSync(CarouselProps);

const decodeMessage = Schema.decodeUnknownSync(CarouselMessage);

const decodeEvents = Schema.decodeUnknownSync(Schema.Array(CarouselEvents));

const decodeModel = Schema.decodeUnknownSync(
  Schema.Struct({ rotationBlocked: Schema.Boolean, rotationHeld: Schema.NullOr(RotationHold) }),
);

const isRequestedIndex = CarouselEvents.guards.RequestedIndex;

const isRequestedRotation = CarouselEvents.guards.RequestedRotation;

function positionOf(props: CarouselProps) {
  return { index: props.index, count: props.slides.length, loop: props.loop === true };
}

function propsChanged(previous: CarouselProps, props: CarouselProps): Observation[] {
  const position = positionOf(props);

  const moved =
    props.index !== previous.index ||
    props.slides.length !== previous.slides.length ||
    props.loop !== previous.loop;

  return [
    ...(props.playing === previous.playing
      ? []
      : [{ action: "SetPlaying", params: [props.playing === true] }]),
    ...(moved ? [{ action: "SetPosition", params: [position], state: { position } }] : []),
  ];
}

const sameIndices = (indices: readonly number[], count: number) =>
  indices.length === count && indices.every((index, position) => index === position);

/**
 * The model's position is a snap stop, while Wire frames carry slide indices
 * and the requested `loop`. They only agree when every slide is its own stop
 * and the measured loop matches the prop, so any other geometry is rejected.
 */
function assertOneStopPerSlide(
  { stops, bySlide, loop }: { stops: readonly number[]; bySlide: readonly number[]; loop: boolean },
  props: CarouselProps | undefined,
) {
  const count = props?.slides.length ?? 0;

  if (!sameIndices(stops, count) || !sameIndices(bySlide, count) || loop !== (props?.loop === true))
    throw new Error(
      `rotationTrace needs one stop per slide and the requested loop, measured ${JSON.stringify({ stops, bySlide, loop })} for ${count} slides`,
    );
}

function updated(
  entry: Extract<MessageLog.WireEntry, { readonly _tag: "Update" }>,
  props: CarouselProps | undefined,
) {
  const model = decodeModel(entry.model);
  const blocked = model.rotationBlocked;
  const events = decodeEvents(entry.events);

  const steps = CarouselMessage.matchOrElse(
    decodeMessage(entry.message),
    {
      ChangedMotion: ({ motion }): Observation[] => [{ action: "ChangedMotion", params: [motion] }],
      Navigated: ({ reason }): Observation[] => {
        if (reason !== "autoplay") return [];

        const request = events.find(isRequestedIndex);

        if (request === undefined) throw new Error("Expected a controlled autoplay index request");

        return [
          { action: "AutoplayTick", state: { blocked } },
          { action: "Navigated", params: [request.index] },
        ];
      },
      FocusedWithin: (): Observation[] => [{ action: "FocusedWithin", state: { blocked } }],
      ChangedRotationHold: ({ held }): Observation[] => [
        {
          action: "ChangedRotationHold",
          params: [held ?? "none"],
          state: { held: model.rotationHeld ?? "none" },
        },
      ],
      MeasuredSlides: (geometry): Observation[] => {
        assertOneStopPerSlide(geometry, props);

        return [];
      },
      PressedRotation: (): Observation[] => [{ action: "PressedRotation", state: { blocked } }],
    },
    (): Observation[] => [],
  );

  const request = events.find(isRequestedRotation);

  if (request === undefined) return steps;

  const last = steps.at(-1);

  if (last === undefined) throw new Error("Expected an update before RequestedRotation");

  return [
    ...steps.slice(0, -1),
    { ...last, state: { ...last.state, request: request.playing ? "play" : "pause" } },
    { action: "ConsumerRefuses", state: { request: "none" } },
  ];
}

/**
 * Project a run of the Carousel under a refusing consumer to everystate's
 * `conform` JSON Lines. Carousel `Mounted`, `PropsChanged` and `Update` Wire
 * frames become model actions, and each `RequestedRotation`, which only a
 * Pause, Play or focus stop emits, becomes `ConsumerRefuses`. Hover, focus
 * and reduced-motion inputs have no Wire frame, so the test records them as
 * `environment` entries when it fires them. Observed state comes from the
 * Model after each update, never from the message that caused it. Positions
 * are slide indices, so it throws on any measured geometry that is not one
 * stop per slide with the requested loop.
 */
export function rotationTrace(entries: readonly RotationTraceEntry[]) {
  const observations: Observation[] = [];
  let previous: CarouselProps | undefined;

  for (const entry of entries) {
    if ("environment" in entry) {
      observations.push(entry.environment);

      continue;
    }

    if (!("component" in entry) || entry.component !== "Carousel") continue;

    const steps = Match.value(entry).pipe(
      Match.tag("Mounted", (mounted): Observation[] => {
        previous = decodeProps(mounted.props);

        return [
          {
            state: {
              playing: previous.playing === true,
              blocked: decodeModel(mounted.model).rotationBlocked,
              position: positionOf(previous),
            },
          },
        ];
      }),
      Match.tag("PropsChanged", (changed): Observation[] => {
        const props = decodeProps(changed.props);
        const steps = previous === undefined ? [] : propsChanged(previous, props);
        previous = props;

        return steps;
      }),
      Match.tag("Update", (update) => updated(update, previous)),
      Match.orElse((): Observation[] => []),
    );

    observations.push(...steps);
  }

  return observations.map((observation) => JSON.stringify(observation)).join("\n");
}
