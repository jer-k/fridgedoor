import { Effect, Predicate, Schema } from "effect";
import type { Component, View } from "effect/ui";
import type { Case } from "effect/ui/testing";
import { BrowserHost, Html } from "effect/ui/html";
import {
  StoryComponentTypeId,
  type StoryComponent,
  type StoryEnv,
  type StoryLayer,
  type UpdateStory,
} from "./types.ts";

const StoryEnvSchema = Schema.Struct({
  args: Schema.Record(Schema.String, Schema.Unknown),
  globals: Schema.Record(Schema.String, Schema.Unknown),
});

/** Whether `u` is a component prepared by `headlessStory` or `componentStory`. */
export const isStoryComponent = (u: unknown): u is StoryComponent =>
  Predicate.hasProperty(u, StoryComponentTypeId);

/**
 * Prepares a headless component for Storybook. Controls edit its props, and
 * `view` draws its parts as a consumer would, with the render's args and
 * toolbar globals at hand. Its events are the story's actions.
 */
export function headlessStory<H extends Component.Headless.Any>(
  component: H,
  view: (
    h: Html.Tags<never>,
    parts: Component.Headless.Parts<H>,
    story: StoryEnv,
  ) => View.Content<never>,
): StoryComponent<Component.Props<H>> {
  type Props = Component.Props<H>;

  // SAFETY: `H` is a headless component of these props and parts; the alias only names them.
  const headless = component as Component.Headless<Props, unknown, Component.Headless.Parts<H>>;

  const Host = Html.component({
    name: `${headless.definition.name}Story`,
    props: Schema.Struct({ props: headless.props, story: StoryEnvSchema }),
    model: Schema.Void,
    message: Schema.Never,
  }).make({
    init: () => undefined,
    update: () => undefined,
    view: (h) =>
      headless(h, {
        props: h.props.props,
        view: (parts) => view(h, parts, h.props.story),
      }),
  });

  return {
    [StoryComponentTypeId]: StoryComponentTypeId,
    name: headless.definition.name,
    props: headless.props,
    target: headless.definition,
    mount: (props, env, container) =>
      Effect.map(
        BrowserHost.mountEffect(Host, { props, story: env }, container, { head: false }),
        (root): UpdateStory<Props> =>
          (props, env) =>
            root.setProps({ props, story: env }),
      ),
  };
}

/** Options of `componentStory`. */
export interface ComponentStoryOptions {
  /**
   * The component whose events are the story's actions, for a wrapper that
   * renders the component under story. Defaults to the component itself.
   */
  readonly target?: { readonly definition: Component.Definition.Any } | undefined;
}

/**
 * Prepares an HTML component for Storybook. Controls edit its props, and
 * arg changes reach it as new props without a remount. Services it needs
 * come from `parameters.effect.layer`.
 */
export function componentStory<
  Name extends string,
  Props,
  Model,
  Message,
  Events,
  R,
  V extends View.Elements,
>(
  component: Component.Members<Name, Props, Model, Message, Events, R, V, any> &
    BrowserHost.HtmlRoot<V>,
  options?: ComponentStoryOptions,
): StoryComponent<Props> {
  return {
    [StoryComponentTypeId]: StoryComponentTypeId,
    name: component.definition.name,
    props: component.props,
    target: options?.target?.definition ?? component.definition,
    mount: (props, _env, container) =>
      Effect.map(
        BrowserHost.mountEffect(component, Effect.succeed(props), container, { head: false }),
        (root): UpdateStory<Props> =>
          (props) =>
            root.setProps(props),
      ),
  };
}

/** What a story reuses from a Case: its component, props and Layer. */
export interface CaseStory<C extends Case.AnyComponent> {
  readonly component: C;
  readonly args: Component.Props<C>;
  readonly layer: StoryLayer | undefined;
}

/**
 * The component, props and Layer of a Case, to start a story from the same
 * fixture. Throws for a missing Case or one whose props are an Effect.
 */
export function fromCase<C extends Case.AnyComponent>(
  testCase: Case.Case<C, any> | undefined,
): CaseStory<C> {
  if (testCase === undefined) throw new Error("The story names a case that does not exist.");

  const props: unknown = testCase.props;

  if (Effect.isEffect(props)) throw new Error(`${testCase.name} has Effect props.`);

  return {
    component: testCase.component,
    // SAFETY: a Case's props are the component's props or an Effect of them, ruled out above.
    args: props as Component.Props<C>,
    layer: testCase.layer,
  };
}
