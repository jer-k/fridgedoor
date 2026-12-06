import { Exit, Predicate, Schema } from "effect";
import type { Args, ArgsEnhancer, Globals, Parameters } from "storybook/internal/types";
import type { ArgValue, EffectParameters, EffectRenderer } from "./types.ts";

const isPlainObject = (u: ArgValue): u is Args => {
  if (!Predicate.isObject(u) || Array.isArray(u)) return false;

  const prototype = Object.getPrototypeOf(u);

  return prototype === Object.prototype || prototype === null;
};

/**
 * ISO text for a `Date`, without milliseconds when they are zero. Storybook
 * revives UTC timestamp strings as Dates when args cross its channel.
 */
export function isoText(date: Date): string {
  const text = date.toISOString();

  return date.getUTCMilliseconds() === 0 ? text.replace(".000Z", "Z") : text;
}

const timestampText = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

/** Whether `u` is UTC timestamp text, which Storybook revives as a `Date`. */
export const isTimestampText = (u: unknown): u is string =>
  Predicate.isString(u) && timestampText.test(u);

/**
 * Turns Storybook's revived Dates back into ISO text and drops `undefined`
 * entries, deeply through arrays and plain objects. Other values are kept.
 */
export function normalizeArgs(args: Readonly<Args>): Args {
  const normalized: Args = {};

  for (const [key, entry] of Object.entries(args)) {
    if (entry !== undefined) normalized[key] = normalizeValue(entry);
  }

  return normalized;
}

function normalizeValue(value: ArgValue): ArgValue {
  if (Predicate.isDate(value)) return isoText(value);

  if (Array.isArray(value)) return value.map(normalizeValue);

  return isPlainObject(value) ? normalizeArgs(value) : value;
}

/** The fields of a Struct props Schema, or `undefined` for any other Schema. */
export function structFields(schema: Schema.Top): Readonly<Record<string, Schema.Top>> | undefined {
  // SAFETY: a Schema with an object of `fields` is a Struct, whose fields are Schemas.
  return Predicate.hasProperty(schema, "fields") && Predicate.isObject(schema.fields)
    ? (schema.fields as Readonly<Record<string, Schema.Top>>)
    : undefined;
}

/**
 * Decodes one value as the Schema's type, or else from its canonical JSON
 * form, which is what an object control edits. A number that is neither is
 * tried as ISO text: a date control sets milliseconds.
 */
function decodeField<S extends Schema.Top>(schema: S, value: ArgValue): S["Type"] {
  const type = Schema.toType(schema);

  const attempts = [
    Schema.decodeUnknownExit(type),
    Schema.decodeUnknownExit(Schema.toCodecJson(type)),
  ];

  for (const decode of attempts) {
    const exit = decode(value);

    if (Exit.isSuccess(exit)) return exit.value;
  }

  if (Predicate.isNumber(value) && Number.isFinite(value)) {
    const text: unknown = isoText(new Date(value));
    const exit = Schema.decodeUnknownExit(type)(text);

    if (Exit.isSuccess(exit)) return exit.value;
  }

  return Schema.decodeUnknownSync(type)(value);
}

/**
 * The props a story mounts with: its args, normalized and decoded through
 * the props Schema. Each field decodes as the type or as canonical JSON, and
 * args that are not props are dropped. Throws the decoding error.
 */
export function propsFromArgs<Props>(schema: Schema.Codec<Props, any>, args: Args): Props {
  const input = normalizeArgs(args);
  const fields = structFields(schema);

  if (fields === undefined) return decodeField(schema, input);

  const props: Args = {};

  for (const [key, field] of Object.entries(fields)) {
    if (!Object.hasOwn(input, key)) continue;

    props[key] = decodeField(field, input[key]);
  }

  return Schema.decodeUnknownSync(Schema.toType(schema))(props);
}

/** The `effect` parameters of a story, or none. */
export function effectParameters(parameters: Parameters): EffectParameters {
  const effect: EffectParameters | undefined = parameters["effect"];

  return effect ?? {};
}

/** The name of the arg that selects a preset. */
export const presetArg = "preset";

/**
 * The arg update that applies preset `name`: its args, and `undefined` for
 * args that only other presets set.
 */
export function presetUpdate(
  presets: Readonly<Record<string, Readonly<Args>>>,
  name: string,
): Args {
  const update: Args = {};

  for (const preset of Object.values(presets)) {
    for (const key of Object.keys(preset)) update[key] = undefined;
  }

  return { ...update, ...presets[name], [presetArg]: name };
}

/** The name of the preset a story starts from: `args.preset`, or the first. */
function startingPresetName(
  presets: Readonly<Record<string, Readonly<Args>>>,
  initialArgs: Readonly<Args>,
): string | undefined {
  const chosen = initialArgs[presetArg];

  return Predicate.isString(chosen) ? chosen : Object.keys(presets)[0];
}

/** The args of the preset a story starts from, or none. */
export function startingPreset(
  presets: Readonly<Record<string, Readonly<Args>>> | undefined,
  initialArgs: Readonly<Args>,
): Readonly<Args> {
  if (presets === undefined) return {};

  const name = startingPresetName(presets, initialArgs);

  return name === undefined ? {} : (presets[name] ?? {});
}

/**
 * Starts a story with presets from its preset's args. Args the story sets
 * itself win.
 */
export const presetArgsEnhancer: ArgsEnhancer<EffectRenderer> = ({ parameters, initialArgs }) => {
  const { presets } = effectParameters(parameters);

  if (presets === undefined) return {};

  const name = startingPresetName(presets, initialArgs);

  if (name === undefined) return {};

  return Object.fromEntries(
    Object.entries({ ...presets[name], [presetArg]: name }).filter(
      ([key]) => key === presetArg || !Object.hasOwn(initialArgs, key),
    ),
  );
};

/** Copies the toolbar globals named in `globalArgs` into the args. */
export function withGlobalArgs(
  args: Args,
  globalArgs: EffectParameters["globalArgs"],
  globals: Globals,
): Args {
  if (globalArgs === undefined) return args;

  const filled = { ...args };

  for (const [arg, global] of Object.entries(globalArgs)) {
    if (Predicate.isString(global) && globals[global] !== undefined) filled[arg] = globals[global];
  }

  return filled;
}
