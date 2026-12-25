import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { MenuCases } from "./menu.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const menu = (name: string) => HtmlLocator.role("menu", { name });

const item = (name: string) => HtmlLocator.role("menuitem", { name });

const status = HtmlLocator.role("status");

describe("Menu with the real kit", () => {
  it.effect("opens, takes its name from the trigger and sends an action before it closes", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MenuCases.plain);
      const trigger = button("More for Chore");

      yield* play.click(trigger);
      yield* play.expect(menu("More for Chore")).toExist();
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "true");
      yield* play.click(item("Skip today"));
      yield* play.expect(status).toHaveText("Sent: Skip today, closed");
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("sends nothing for a disabled action", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MenuCases.disabled);

      yield* play.click(button("More for Routine"));
      yield* play.expect(item("Skip today")).toHaveAttribute("aria-disabled", "true");
      yield* play.click(item("Skip today"));
      yield* play.expect(status).toHaveText("Sent:");
      yield* play.expect(menu("More for Routine")).toExist();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("names its groups and draws one separator between them", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MenuCases.groups);

      yield* play.click(button("More for Laundry"));
      yield* play.expect(HtmlLocator.role("group", { name: "Mark as…" })).toExist();
      yield* play.expect(HtmlLocator.role("group", { name: "Move to…" })).toExist();
      yield* play.expect(HtmlLocator.role("separator")).toExist();
    }).pipe(Effect.provide(TestHost.layer())),
  );
});

const choice = (name: string) => HtmlLocator.role("menuitemradio", { name });

describe("Menu with a current choice", () => {
  const open = Effect.gen(function* () {
    const play = yield* HtmlPlay.fromCase(MenuCases.choices);

    yield* play.click(button("More for Tasks"));

    return play;
  });

  it.effect("names the group and marks only the current choice", () =>
    Effect.gen(function* () {
      const play = yield* open;

      yield* play.expect(HtmlLocator.role("group", { name: "View" })).toExist();
      yield* play.expect(choice("By person")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(choice("By time of day")).toHaveAttribute("aria-checked", "false");
      yield* play.expect(item("Add view")).toExist();
      yield* play.expect(HtmlLocator.role("separator")).toExist();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("sends a new choice once, before it closes, and moves the check", () =>
    Effect.gen(function* () {
      const play = yield* open;

      yield* play.click(choice("By time of day"));
      yield* play.expect(status).toHaveText("Sent: By time of day, closed");
      yield* play.click(button("More for Tasks"));
      yield* play.expect(choice("By time of day")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(choice("By person")).toHaveAttribute("aria-checked", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("only closes when the current choice is picked again", () =>
    Effect.gen(function* () {
      const play = yield* open;

      yield* play.click(choice("By person"));
      yield* play.expect(status).toHaveText("Sent: closed");
      yield* play.expect(button("More for Tasks")).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("names a group by its visible title, with actions before and after", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MenuCases.mixed);

      yield* play.click(button("More for Board"));
      yield* play.expect(HtmlLocator.role("group", { name: "Show tasks" })).toExist();
      yield* play.expect(item("Add view")).toExist();
      yield* play.expect(item("Edit view")).toExist();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("keeps a separate check in each of two groups", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MenuCases.choicePair);

      yield* play.click(button("More for Sorted"));
      yield* play.click(choice("Oldest"));
      yield* play.click(button("More for Sorted"));
      yield* play.expect(choice("Oldest")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(choice("By person")).toHaveAttribute("aria-checked", "true");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("highlights the first item from the keyboard and jumps by typing", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MenuCases.mixed);

      yield* play.focus(button("More for Board"));
      yield* play.press("ArrowDown");
      yield* play.expect(item("Add view")).toHaveAttribute("data-highlighted", "");
      yield* play.focus(item("Add view"));
      yield* play.press("b");
      yield* play.expect(choice("By person")).toHaveAttribute("data-highlighted", "");
      yield* play.focus(choice("By person"));
      yield* play.press("Enter");
      yield* play.expect(status).toHaveText("Sent: closed");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});

describe("Menu from the keyboard", () => {
  const open = (key: "ArrowDown" | "ArrowUp") =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MenuCases.icons);

      yield* play.focus(button("More for Dinner"));
      yield* play.press(key);
      yield* play.expect(menu("More for Dinner")).toExist();

      return play;
    });

  const highlighted = (name: string) => HtmlLocator.role("menuitem", { name });

  it.effect("moves with arrows, Home, End and typing, and picks with Enter", () =>
    Effect.gen(function* () {
      const play = yield* open("ArrowDown");

      yield* play.expect(highlighted("Edit")).toHaveAttribute("data-highlighted", "");
      yield* play.focus(item("Edit"));

      const steps = [
        ["ArrowDown", "Change day"],
        ["End", "Skip today"],
        ["Home", "Edit"],
        ["ArrowUp", "Skip today"],
        ["c", "Change day"],
      ] as const;

      for (const [key, name] of steps) {
        yield* play.press(key);
        yield* play.expect(highlighted(name)).toHaveAttribute("data-highlighted", "");
        yield* play.focus(item(name));
      }

      yield* play.press("Enter");
      yield* play.expect(status).toHaveText("Sent: Change day, closed");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("opens on the last action with ArrowUp", () =>
    Effect.gen(function* () {
      const play = yield* open("ArrowUp");

      yield* play.expect(highlighted("Skip today")).toHaveAttribute("data-highlighted", "");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("closes on Escape and sends only the close", () =>
    Effect.gen(function* () {
      const play = yield* open("ArrowDown");

      yield* play.focus(item("Edit"));
      yield* play.press("Escape");
      yield* play.expect(status).toHaveText("Sent: closed");
      yield* play.expect(button("More for Dinner")).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
