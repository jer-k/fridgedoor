import { assert, describe, it } from "@effect/vitest";
import { Schema } from "effect";
import type { Args } from "storybook/internal/types";
import {
  presetArgsEnhancer,
  presetUpdate,
  propsFromArgs,
  startingPreset,
  withGlobalArgs,
} from "../src/args.ts";
import { isoText, normalizeArgs } from "../src/index.ts";

type EnhancerContext = Parameters<typeof presetArgsEnhancer>[0];

const enhancerContext = (parameters: Args, initialArgs: Args): EnhancerContext =>
  // SAFETY: the preset enhancer reads only the parameters and initial args.
  ({ parameters, initialArgs }) as EnhancerContext;

describe("isoText", () => {
  it("leaves out zero milliseconds", () => {
    assert.strictEqual(isoText(new Date("2026-11-03T09:30:00Z")), "2026-11-03T09:30:00Z");
    assert.strictEqual(isoText(new Date("2026-11-03T09:30:00.250Z")), "2026-11-03T09:30:00.250Z");
  });
});

describe("normalizeArgs", () => {
  it("turns revived Dates back into text, deeply, and drops undefined args", () => {
    const at = new Date("2026-11-03T09:30:00Z");

    assert.deepStrictEqual(
      normalizeArgs({
        now: at,
        gone: undefined,
        rows: [{ start: at, title: "Dentist", note: undefined }],
        count: 2,
      }),
      {
        now: "2026-11-03T09:30:00Z",
        rows: [{ start: "2026-11-03T09:30:00Z", title: "Dentist" }],
        count: 2,
      },
    );
  });
});

describe("propsFromArgs", () => {
  const Props = Schema.Struct({
    now: Schema.String,
    at: Schema.Date,
    count: Schema.Finite,
    label: Schema.optional(Schema.String),
  });

  it("decodes each prop as its type or from canonical JSON, dropping other args", () => {
    const props = propsFromArgs(Props, {
      now: "2026-11-03T09:30:00Z",
      at: "2026-11-03T09:30:00.000Z",
      count: 3,
      preset: "Household",
    });

    assert.strictEqual(props.now, "2026-11-03T09:30:00Z");
    assert.instanceOf(props.at, Date);
    assert.strictEqual(props.at.toISOString(), "2026-11-03T09:30:00.000Z");
    assert.strictEqual(props.count, 3);
    assert.notProperty(props, "preset");
    assert.notProperty(props, "label");
  });

  it("reads a Date or a date control's milliseconds as ISO text", () => {
    const at = new Date("2026-11-03T09:30:00Z");

    assert.strictEqual(propsFromArgs(Props, { now: at, at, count: 0 }).now, "2026-11-03T09:30:00Z");
    assert.strictEqual(
      propsFromArgs(Props, { now: at.getTime(), at, count: 0 }).now,
      "2026-11-03T09:30:00Z",
    );
  });

  it("throws the decoding error for an invalid arg", () => {
    assert.throws(() => propsFromArgs(Props, { now: "x", at: new Date(0), count: "many" }));
  });
});

describe("presets", () => {
  const presets = {
    Household: { month: "2026-11", zone: "America/Los_Angeles" },
    Samoa: { month: "2011-12", zone: "Pacific/Apia", selectedDay: "2011-12-31" },
  };

  it("applies a preset and clears args only other presets set", () => {
    assert.deepStrictEqual(presetUpdate(presets, "Household"), {
      month: "2026-11",
      zone: "America/Los_Angeles",
      selectedDay: undefined,
      preset: "Household",
    });
  });

  it("starts from args.preset, or the first preset", () => {
    assert.deepStrictEqual(startingPreset(presets, {}), presets.Household);
    assert.deepStrictEqual(startingPreset(presets, { preset: "Samoa" }), presets.Samoa);
    assert.deepStrictEqual(startingPreset(undefined, {}), {});
  });

  it("fills a story's starting args from its preset, keeping the story's own", () => {
    const parameters = { effect: { presets } };

    assert.deepStrictEqual(presetArgsEnhancer(enhancerContext(parameters, { zone: "UTC" })), {
      month: "2026-11",
      preset: "Household",
    });
    assert.deepStrictEqual(presetArgsEnhancer(enhancerContext({}, {})), {});
  });
});

describe("withGlobalArgs", () => {
  it("copies the named toolbar globals into the args", () => {
    assert.deepStrictEqual(
      withGlobalArgs({ look: "gallery", count: 1 }, { look: "look" }, { look: "ambient" }),
      { look: "ambient", count: 1 },
    );
    assert.deepStrictEqual(withGlobalArgs({ look: "gallery" }, { look: "look" }, {}), {
      look: "gallery",
    });
  });
});
