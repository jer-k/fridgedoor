import { assert, describe, it } from "@effect/vitest";
import { Schema } from "effect";
import type { Args, ArgTypes } from "storybook/internal/types";
import { schemaArgTypes } from "../src/index.ts";
import { argTypesEnhancer } from "../src/schema-arg-types.ts";
import { counterStory } from "./counter.fixtures.ts";

type EnhancerContext = Parameters<typeof argTypesEnhancer>[0];

const enhancerContext = (parameters: Args, argTypes: ArgTypes): EnhancerContext =>
  // SAFETY: the argTypes enhancer reads only these fields of the context.
  ({ component: counterStory, parameters, argTypes, initialArgs: {} }) as EnhancerContext;

describe("schemaArgTypes", () => {
  const Props = Schema.Struct({
    view: Schema.Literals(["month", "week"]),
    zone: Schema.Literals([
      "UTC",
      "America/Los_Angeles",
      "Europe/London",
      "Pacific/Apia",
      "Asia/Tokyo",
    ]),
    live: Schema.Boolean,
    maxVisible: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 6 })),
    interval: Schema.Union([Schema.Finite, Schema.Literals(["Infinity", "-Infinity", "NaN"])]),
    offset: Schema.Int,
    title: Schema.String.annotate({ description: "The heading." }),
    now: Schema.String,
    selectedDay: Schema.NullOr(Schema.String),
    rows: Schema.Array(Schema.Struct({ id: Schema.String })),
    locale: Schema.optional(Schema.String),
  });

  const argTypes = schemaArgTypes(Props, { now: "2026-11-03T09:30:00Z" });

  it("picks a control for each prop", () => {
    assert.deepStrictEqual(argTypes["view"]?.control, { type: "inline-radio" });
    assert.deepStrictEqual(argTypes["view"]?.options, ["month", "week"]);
    assert.deepStrictEqual(argTypes["zone"]?.control, { type: "select" });
    assert.deepStrictEqual(argTypes["live"]?.control, { type: "boolean" });
    assert.deepStrictEqual(argTypes["maxVisible"]?.control, {
      type: "number",
      min: 1,
      max: 6,
      step: 1,
    });
    assert.deepStrictEqual(argTypes["interval"]?.control, { type: "number" });
    assert.deepStrictEqual(argTypes["offset"]?.control, { type: "number", step: 1 });
    assert.deepStrictEqual(argTypes["title"]?.control, { type: "text" });
    assert.deepStrictEqual(argTypes["rows"]?.control, { type: "object" });
  });

  it("gives a date control to text whose sample is a UTC timestamp", () => {
    assert.deepStrictEqual(argTypes["now"]?.control, { type: "date" });
  });

  it("leaves null out of a nullable prop's control", () => {
    assert.deepStrictEqual(argTypes["selectedDay"]?.control, { type: "text" });
  });

  it("marks required props and keeps descriptions", () => {
    assert.strictEqual(argTypes["title"]?.description, "The heading.");
    assert.deepInclude(argTypes["title"]?.type, { required: true });
    assert.deepInclude(argTypes["locale"]?.type, { required: false });
  });
});

describe("argTypesEnhancer", () => {
  it("adds the preset select, keeps declared argTypes and hides global args", () => {
    const argTypes = argTypesEnhancer(
      enhancerContext(
        {
          effect: {
            presets: { One: { count: 1 }, Two: { count: 2 } },
            globalArgs: { label: "look" },
          },
        },
        { count: { description: "How many." } },
      ),
    );

    assert.deepStrictEqual(Object.keys(argTypes)[0], "preset");
    assert.deepStrictEqual(argTypes["preset"]?.options, ["One", "Two"]);
    assert.deepStrictEqual(argTypes["count"]?.control, { type: "number" });
    assert.strictEqual(argTypes["count"]?.description, "How many.");
    assert.deepInclude(argTypes["label"]?.table, { disable: true });
  });
});
