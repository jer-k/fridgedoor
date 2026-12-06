// @vitest-environment happy-dom
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import type { Args, Parameters } from "storybook/internal/types";
import {
  componentStory,
  renderStory,
  type EmittedEvent,
  type StoryComponent,
  type StoryKey,
  type StoryLayer,
} from "../src/index.ts";
import {
  Counter,
  CounterEvents,
  CounterPair,
  Greeting,
  greetedCounter,
} from "./counter.fixtures.ts";

interface Logged {
  readonly name: string;
  readonly event: EmittedEvent;
}

interface ShownError {
  readonly title: string;
  readonly description: string;
}

interface Render {
  readonly id?: string;
  readonly component?: StoryComponent;
  readonly args?: Args;
  readonly layer?: StoryLayer | undefined;
  readonly key?: StoryKey;
  readonly parameters?: Parameters;
  readonly forceRemount?: boolean;
}

const counter = componentStory(Counter);

function setup() {
  const canvas = document.createElement("div");
  const actions: Array<Logged> = [];
  const errors: Array<ShownError> = [];
  const updates: Array<Args> = [];

  document.body.replaceChildren(canvas);

  const render = (options: Render = {}) => {
    const args = options.args ?? { label: "Count", count: 1 };

    return renderStory(
      {
        id: options.id ?? "counter--default",
        forceRemount: options.forceRemount ?? false,
        args,
        parameters: options.parameters ?? {},
        story: () => ({
          component: options.component ?? counter,
          props: args,
          env: { args, globals: {} },
          layer: options.layer,
          key: options.key,
          dataset: { look: "plain" },
        }),
      },
      canvas,
      {
        showMain: () => undefined,
        showError: (error) => errors.push(error),
        action: (name) => (event) => actions.push({ name, event }),
        updateArgs: (update) => updates.push(update),
      },
    );
  };

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  const buttons = () => [...canvas.querySelectorAll("button")];

  const click = async (name: string) => {
    const button = buttons().find((element) => element.textContent === name);

    assert.isDefined(button, `no button named ${name}`);
    button.click();
    await settle();
  };

  return { canvas, actions, errors, updates, render, settle, buttons, click };
}

describe("renderStory", () => {
  it("mounts a story in a wrapper with the story's data attributes", async () => {
    const { canvas, render, buttons } = setup();

    await render();

    const wrapper = canvas.firstElementChild;

    assert.instanceOf(wrapper, HTMLElement);
    assert.strictEqual(wrapper.className, "effect-story");
    assert.strictEqual(wrapper.dataset["look"], "plain");
    assert.strictEqual(buttons()[0]?.textContent, "Count 1");
  });

  it("gives new args to the mounted story without remounting it", async () => {
    const { canvas, render, buttons, settle } = setup();

    await render();

    const wrapper = canvas.firstElementChild;
    const button = buttons()[0];

    await render({ args: { label: "Count", count: 2 } });
    await settle();

    assert.strictEqual(canvas.firstElementChild, wrapper);
    assert.strictEqual(buttons()[0], button);
    assert.strictEqual(button?.textContent, "Count 2");
  });

  it("remounts for a new key, Layer, story or forced remount", async () => {
    const { canvas, render } = setup();
    const layer = Layer.succeed(Greeting, { text: "Hello" });

    await render({ key: "one" });

    const wrappers = [canvas.firstElementChild];

    await render({ key: "two" });
    wrappers.push(canvas.firstElementChild);

    await render({ key: "two", component: greetedCounter, layer });
    wrappers.push(canvas.firstElementChild);

    await render({ key: "two", component: greetedCounter, layer, id: "counter--other" });
    wrappers.push(canvas.firstElementChild);

    await render({
      key: "two",
      component: greetedCounter,
      layer,
      id: "counter--other",
      forceRemount: true,
    });
    wrappers.push(canvas.firstElementChild);

    assert.strictEqual(new Set(wrappers).size, 5);
    assert.strictEqual(canvas.childElementCount, 1);
  });

  it("keeps only the latest of overlapping renders mounted", async () => {
    const { canvas, render } = setup();
    let live = 0;

    const layer = Layer.effect(
      Greeting,
      Effect.acquireRelease(
        Effect.sync(() => {
          live += 1;

          return { text: "Held" };
        }),
        () => Effect.sync(() => (live -= 1)),
      ),
    );

    const [first, second] = await Promise.all([
      render({ component: greetedCounter, layer, key: "one" }),
      render({ component: greetedCounter, layer, key: "two" }),
    ]);

    assert.strictEqual(live, 1);
    assert.strictEqual(canvas.childElementCount, 1);

    await first();
    assert.strictEqual(live, 1);

    await second();
    assert.strictEqual(live, 0);
  });

  it("provides the story's Layer to the mount", async () => {
    const { render, buttons } = setup();

    await render({ component: greetedCounter, layer: Layer.succeed(Greeting, { text: "Hi" }) });

    assert.strictEqual(buttons()[0]?.textContent, "Hi 1");
  });

  it("tears down: interrupts the mount, releasing its Layer, and removes the story", async () => {
    const { canvas, render } = setup();
    const released: Array<string> = [];

    const layer = Layer.effect(
      Greeting,
      Effect.acquireRelease(Effect.succeed({ text: "Held" }), () =>
        Effect.sync(() => released.push("Greeting")),
      ),
    );

    const teardown = await render({ component: greetedCounter, layer });

    assert.deepStrictEqual(released, []);

    await teardown();

    assert.deepStrictEqual(released, ["Greeting"]);
    assert.strictEqual(canvas.childElementCount, 0);
  });

  it("reports the events of the component under story only", async () => {
    const { render, actions, click } = setup();

    await render({ component: componentStory(CounterPair, { target: Counter }) });
    await click("Count b 1");
    await click("Count 1");

    assert.deepStrictEqual(
      actions.map(({ name, event }) => [name, event]),
      [["Pressed", CounterEvents.Pressed({ count: 1 })]],
    );
  });

  it("reports every instance's events when actions is all", async () => {
    const { render, actions, click } = setup();

    await render({
      component: componentStory(CounterPair, { target: Counter }),
      parameters: { effect: { actions: "all" } },
    });
    await click("Count b 1");
    await click("Count 1");

    assert.deepStrictEqual(
      actions.map(({ name }) => name),
      ["Pressed", "Pressed"],
    );
  });

  it("turns events into arg updates with eventArgs", async () => {
    const { render, updates, click } = setup();

    await render({
      parameters: {
        effect: {
          eventArgs: { Pressed: (event: { count: number }) => ({ count: event.count + 1 }) },
        },
      },
    });
    await click("Count 1");

    assert.deepStrictEqual(updates, [{ count: 2 }]);
  });

  it("shows a throwing eventArgs handler without breaking the story", async () => {
    const { render, errors, actions, click, settle, buttons } = setup();

    await render({
      parameters: {
        effect: {
          eventArgs: {
            Pressed: () => {
              throw new Error("handler broke");
            },
          },
        },
      },
    });
    await click("Count 1");
    await settle();

    assert.strictEqual(actions.length, 1);
    assert.strictEqual(errors[0]?.title, "Reporting Pressed failed");
    assert.include(errors[0]?.description, "handler broke");

    await click("Count 1");

    assert.strictEqual(actions.length, 2);
    assert.strictEqual(buttons()[0]?.textContent, "Count 1");
  });

  it("shows a mount failure with its pretty cause", async () => {
    const { render, errors, settle } = setup();

    await render({
      component: greetedCounter,
      layer: Layer.effectDiscard(Effect.die("no greeting")),
    });
    await settle();

    assert.strictEqual(errors[0]?.title, "Effect UI story failed to mount");
    assert.include(errors[0]?.description, "no greeting");
  });

  it("shows a component failure after the mount", async () => {
    const { render, errors, click, settle } = setup();

    await render();
    await click("Break Count");
    await settle();

    assert.include(errors[0]?.title, "Counter");
    assert.include(errors[0]?.description, "the counter broke");
  });

  it("shows invalid args without mounting", async () => {
    const { canvas, errors } = setup();

    await renderStory(
      {
        id: "counter--invalid",
        forceRemount: false,
        args: {},
        parameters: {},
        story: () => {
          throw new Error("count is missing");
        },
      },
      canvas,
      {
        showMain: () => undefined,
        showError: (error) => errors.push(error),
        action: () => () => undefined,
        updateArgs: () => undefined,
      },
    );

    assert.strictEqual(errors[0]?.title, "Invalid story args");
    assert.include(errors[0]?.description, "count is missing");
    assert.strictEqual(canvas.childElementCount, 0);
  });
});
