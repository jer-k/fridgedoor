import { Cause, Context, Effect, Fiber, Layer, Predicate, type Scope } from "effect";
import { MessageLog } from "effect/ui";
import { action } from "storybook/actions";
import { UPDATE_STORY_ARGS } from "storybook/internal/core-events";
import type {
  Args,
  ArgsStoryFn,
  DecoratorFunction,
  Parameters,
  RenderToCanvas,
} from "storybook/internal/types";
import { addons, useArgs, useEffect, useRef } from "storybook/preview-api";
import { storyEvents, type EmittedEvent } from "./actions.ts";
import {
  effectParameters,
  presetArg,
  presetUpdate,
  propsFromArgs,
  withGlobalArgs,
} from "./args.ts";
import { isStoryComponent } from "./story.ts";
import type {
  EffectRenderer,
  StoryComponent,
  StoryKey,
  StoryLayer,
  StoryResult,
  UpdateStory,
} from "./types.ts";

/** What a render needs from Storybook: its story, args and parameters. */
export interface RenderRequest {
  readonly id: string;
  readonly forceRemount: boolean;
  readonly story: () => StoryResult;
  readonly args: Args;
  readonly parameters: Parameters;
}

/** What a render reports to Storybook. */
export interface RenderCallbacks {
  readonly showMain: () => void;
  readonly showError: (error: { readonly title: string; readonly description: string }) => void;
  readonly action: (name: string) => (event: EmittedEvent) => void;
  readonly updateArgs: (args: Args) => void;
}

/** Ends a mounted story: interrupts its fiber and removes its element. */
export type Teardown = () => Promise<void>;

interface Mounted {
  readonly id: string;
  readonly component: StoryComponent;
  readonly layer: StoryLayer | undefined;
  readonly key: StoryKey;
  readonly wrapper: HTMLElement;
  readonly ready: Promise<void>;
  readonly stop: Teardown;
  request: RenderRequest;
  update: UpdateStory<unknown> | undefined;
}

const mounts = new WeakMap<Element, Mounted>();

const claims = new WeakMap<Element, object>();

const noTeardown: Teardown = () => Promise.resolve();

function setDataset(element: HTMLElement, dataset: StoryResult["dataset"]) {
  for (const [key, value] of Object.entries(dataset ?? {})) {
    if (value === undefined) delete element.dataset[key];
    else element.dataset[key] = value;
  }
}

const describe = (cause: Cause.Cause<unknown>) => Cause.pretty(cause);

/**
 * Mounts a story into `canvas`, or gives the mounted one new props when only
 * its args or globals changed. A new story, component, Layer or key, or a
 * forced remount, interrupts the previous fiber first. The latest call owns
 * the canvas: an earlier call still waiting on a previous mount gives up and
 * returns a no-op teardown. Returns the teardown.
 */
export async function renderStory(
  request: RenderRequest,
  canvas: HTMLElement,
  callbacks: RenderCallbacks,
): Promise<Teardown> {
  const claim = {};
  const superseded = () => claims.get(canvas) !== claim;

  claims.set(canvas, claim);

  const previous = mounts.get(canvas);
  let story: StoryResult;

  try {
    story = request.story();
  } catch (error) {
    callbacks.showError({ title: "Invalid story args", description: describe(Cause.die(error)) });

    return previous?.stop ?? noTeardown;
  }

  if (
    previous !== undefined &&
    previous.id === request.id &&
    previous.component === story.component &&
    previous.layer === story.layer &&
    Object.is(previous.key, story.key) &&
    !request.forceRemount
  ) {
    await previous.ready;

    if (superseded()) return noTeardown;

    if (mounts.get(canvas) === previous && previous.update !== undefined) {
      previous.request = request;

      try {
        previous.update(story.props, story.env);
        setDataset(previous.wrapper, story.dataset);
        callbacks.showMain();
      } catch (error) {
        callbacks.showError({
          title: "Invalid story props",
          description: describe(Cause.die(error)),
        });
      }

      return previous.stop;
    }
  }

  await previous?.stop();

  if (superseded()) return noTeardown;

  const wrapper = canvas.ownerDocument.createElement("div");

  wrapper.className = "effect-story";
  setDataset(wrapper, story.dataset);
  canvas.replaceChildren(wrapper);

  const { promise: ready, resolve } = Promise.withResolvers<void>();

  const events = storyEvents(
    story.component.target,
    effectParameters(request.parameters).actions === "all",
  );

  const report = (title: string, cause: Cause.Cause<unknown>) => {
    if (mounts.get(canvas) === current)
      callbacks.showError({ title, description: describe(cause) });
  };

  const record: MessageLog.MessageLog["record"] = (entry) => {
    if (mounts.get(canvas) !== current) return;

    if (Predicate.isTagged(entry, "Failed")) {
      queueMicrotask(() => report(`${entry.path} failed in ${entry.in}`, entry.cause));
    }

    for (const { name, event } of events(entry)) {
      try {
        callbacks.action(name)(event);

        const { args, parameters } = current.request;
        const update = effectParameters(parameters).eventArgs?.[name]?.(event, args);

        if (update !== undefined) callbacks.updateArgs(update);
      } catch (error) {
        queueMicrotask(() => report(`Reporting ${name} failed`, Cause.die(error)));
      }
    }
  };

  const mount = Effect.gen(function* () {
    const services =
      story.layer === undefined
        ? Context.empty()
        : yield* Layer.build(
            // SAFETY: a story's Layer meets its own requirements; a missing service fails the mount, which the story reports.
            story.layer as Layer.Layer<unknown, never, never>,
          );

    // SAFETY: the story's Layer provides what its component's mount needs, as above; the mount's own scope is the story's.
    current.update = yield* (
      story.component.mount(story.props, story.env, wrapper) as Effect.Effect<
        UpdateStory<unknown>,
        never,
        Scope.Scope
      >
    ).pipe(Effect.provide(services));
    resolve();

    return yield* Effect.never;
  });

  const current: Mounted = {
    id: request.id,
    component: story.component,
    layer: story.layer,
    key: story.key,
    wrapper,
    ready,
    request,
    update: undefined,
    stop: async () => {
      if (mounts.get(canvas) === current) mounts.delete(canvas);

      await Effect.runPromise(Fiber.interrupt(fiber));
      wrapper.remove();
    },
  };

  mounts.set(canvas, current);
  callbacks.showMain();

  const fiber = Effect.runFork(
    Effect.scoped(mount).pipe(
      Effect.tapCause((cause) =>
        Effect.sync(() => {
          if (!Cause.hasInterruptsOnly(cause)) report("Effect UI story failed to mount", cause);
        }),
      ),
      Effect.ensuring(Effect.sync(resolve)),
      Effect.provideService(MessageLog.MessageLog, { enabled: true, record }),
      Effect.ignoreCause,
    ),
  );

  await ready;

  return current.stop;
}

/**
 * Renders a story from its args: decodes them through the props Schema,
 * fills args from globals and picks the story's Layer.
 */
export const render: ArgsStoryFn<EffectRenderer> = (args, context) => {
  const { component, parameters, globals } = context;

  if (!isStoryComponent(component)) {
    throw new Error(
      `${context.title} needs a component made with headlessStory or componentStory.`,
    );
  }

  const { globalArgs, layer, key } = effectParameters(parameters);
  const filled = withGlobalArgs(args, globalArgs, globals);

  return {
    component,
    props: propsFromArgs(component.props, filled),
    env: { args: filled, globals },
    layer: Predicate.isFunction(layer) ? layer(filled) : layer,
    key: key?.(filled),
  };
};

/** Storybook's entry to `renderStory`, reporting actions and arg updates. */
export const renderToCanvas: RenderToCanvas<EffectRenderer> = (context, canvas) =>
  renderStory(
    {
      id: context.id,
      forceRemount: context.forceRemount,
      story: () => context.storyFn(),
      args: context.storyContext.args,
      parameters: context.storyContext.parameters,
    },
    canvas,
    {
      showMain: context.showMain,
      showError: context.showError,
      action: (name) => action(name),
      updateArgs: (updatedArgs) =>
        addons.getChannel().emit(UPDATE_STORY_ARGS, { storyId: context.id, updatedArgs }),
    },
  );

/**
 * Applies a preset when the `preset` control changes, or when the story
 * opens on a preset other than its initial one (from the URL): this render
 * uses its args, and Controls are updated to match. Only sync the values,
 * since echoing the preset name can undo a newer selection in Docs.
 */
export const presetDecorator: DecoratorFunction<EffectRenderer> = (storyFn, context) => {
  const [, updateArgs] = useArgs();
  const shown = useRef<unknown>(context.initialArgs[presetArg]);
  const { presets } = effectParameters(context.parameters);
  const name = context.args[presetArg];

  const update =
    presets !== undefined &&
    Predicate.isString(name) &&
    name !== shown.current &&
    Object.hasOwn(presets, name)
      ? presetUpdate(presets, name)
      : undefined;

  shown.current = name;

  useEffect(() => {
    if (update === undefined) return;

    const { [presetArg]: _, ...values } = update;

    updateArgs(values);
  }, [update]);

  return update === undefined ? storyFn() : storyFn({ args: { ...context.args, ...update } });
};
