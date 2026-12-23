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
