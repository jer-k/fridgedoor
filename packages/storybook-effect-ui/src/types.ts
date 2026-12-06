import type { Effect, Layer } from "effect";
import type { Schema } from "effect";
import type { Component } from "effect/ui";
import type {
  Args,
  ComponentAnnotations,
  DecoratorFunction,
  Globals,
  Parameters,
  ProjectAnnotations,
  StoryAnnotations,
  StoryContext as StorybookStoryContext,
  WebRenderer,
} from "storybook/internal/types";

/** Brands the values that `headlessStory` and `componentStory` return. */
export const StoryComponentTypeId = "~@fridgedoor/storybook-effect-ui/StoryComponent" as const;

/** The args and toolbar globals of one render, readable by a story's view. */
export interface StoryEnv {
  readonly args: Args;
  readonly globals: Globals;
}

/** Gives a mounted story the props and environment of a later render. */
export type UpdateStory<Props> = (props: Props, env: StoryEnv) => void;

/**
 * A component prepared for Storybook: the Schema its Controls edit, the
 * component whose events are the story's actions, and how it mounts.
 */
export interface StoryComponent<Props = any> {
  readonly [StoryComponentTypeId]: typeof StoryComponentTypeId;
  readonly name: string;
  readonly props: Schema.Codec<Props, any>;
  readonly target: Component.Definition.Any;
  readonly mount: (
    props: Props,
    env: StoryEnv,
    container: HTMLElement,
  ) => Effect.Effect<UpdateStory<Props>, never, any>;
}

/** One arg's value, as Storybook holds it. */
export type ArgValue = Args[string];

/** Identifies a story's mount; a different key remounts it. */
export type StoryKey = string | number | boolean | null | undefined;

/** A Layer a story provides around its mount, of any services. */
export type StoryLayer = Layer.Layer<never, never, any>;

/** What `render` returns and `renderToCanvas` mounts or updates. */
export interface StoryResult {
  readonly component: StoryComponent;
  readonly props: unknown;
  readonly env: StoryEnv;
  readonly layer: StoryLayer | undefined;
  /** Identifies the mount: a different key remounts the story. */
  readonly key: StoryKey;
  /** Data attributes set on the element that wraps the story, such as a theme. */
  readonly dataset?: Readonly<Record<string, string | undefined>> | undefined;
}

/** The Storybook renderer for Effect UI components. */
export interface EffectRenderer extends WebRenderer {
  component: StoryComponent;
  storyResult: StoryResult;
}

/** The arg that names the chosen preset. */
export interface PresetArgs {
  readonly preset?: string | undefined;
}

/**
 * Story options read from `parameters.effect`. Story parameters are merged
 * over the meta's, so a story can override any of them.
 */
export interface EffectParameters<A extends Args = Args> {
  /**
   * Named sets of args. A `preset` select appears in Controls; choosing an
   * entry writes all of its args, and clears args other presets set. The
   * story starts from `args.preset`, or the first entry.
   */
  readonly presets?: Readonly<Record<string, Partial<A>>> | undefined;
  /**
   * Services provided around the mount, or a function of the args. A change
   * of Layer (by reference) remounts the story.
   */
  readonly layer?: StoryLayer | ((args: A & PresetArgs) => StoryLayer | undefined) | undefined;
  /**
   * A key from the args. When it changes the story remounts, as a keyed
   * child restarts: for a component that reads props only in `init`.
   */
  readonly key?: ((args: A & PresetArgs) => StoryKey) | undefined;
  /**
   * `"component"` (the default) logs the events of the component under
   * story only: the first instance of its target. `"all"` logs every
   * instance's events.
   */
  readonly actions?: "component" | "all" | undefined;
  /**
   * Arg updates for the target's events, by event tag. A controlled
   * component then behaves as it would under a parent that owns its state,
   * and Controls show that state.
   */
  readonly eventArgs?:
    | { readonly [tag: string]: ((event: any, args: A & PresetArgs) => Partial<A>) | undefined }
    | undefined;
  /**
   * Args filled from toolbar globals, as `{ arg: global }`. They are hidden
   * from Controls.
   */
  readonly globalArgs?: { readonly [K in keyof A]?: string } | undefined;
}

/** `parameters` with typed Effect UI options. */
export type EffectStoryParameters<A extends Args = Args> = Parameters & {
  readonly effect?: EffectParameters<A> | undefined;
};

/** Metadata for a component's stories: its title, component and options. */
export type Meta<A extends Args = Args> = Omit<
  ComponentAnnotations<EffectRenderer, A>,
  "parameters"
> & {
  parameters?: EffectStoryParameters<A>;
};

/** One story: args, argTypes and options over the meta's. */
export type StoryObj<A extends Args = Args> = Omit<
  StoryAnnotations<EffectRenderer, A>,
  "parameters"
> & {
  parameters?: EffectStoryParameters<A>;
};

/** A story decorator. */
export type Decorator<A extends Args = Args> = DecoratorFunction<EffectRenderer, A>;

/** The context a decorator or render function receives. */
export type StoryContext<A extends Args = Args> = StorybookStoryContext<EffectRenderer, A>;

/** The annotations of `.storybook/preview.ts`. */
export type Preview = ProjectAnnotations<EffectRenderer>;
