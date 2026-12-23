import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { CheckboxCases, CheckboxShowcase } from "./checkbox.cases.ts";

const box = (name: string) => HtmlLocator.role("checkbox", { name });

const status = HtmlLocator.role("status");

describe("Checkbox input", () => {
  it.effect("sends one message a press, from the box", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckboxCases.alone);

      yield* play.click(box("Done: Buy milk"));
      yield* play.expect(box("Done: Buy milk")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(status).toHaveText("Sent: alone true");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("toggles once from a press on its field label", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckboxCases.setting);

      yield* play.click(Locator.text("Remind me the night before"));
      yield* play.expect(status).toHaveText("Sent: field true");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("toggles a choice from its label and keeps the order of the options", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckboxCases.weekdays);

      yield* play.click(Locator.text("Sat"));
      yield* play.click(box("Tue"));
      yield* play.expect(status).toHaveText("Sent: weekdays Mon+Sat, weekdays Mon+Tue+Sat");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("sends nothing from a disabled box's label", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckboxCases.disabled);

      yield* Effect.exit(play.click(Locator.text("Remind me the night before")));
      yield* Effect.exit(play.click(box("Remind me the night before")));
      yield* play.expect(status).toHaveText("Sent:");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("shows the caller's value when a toggle is refused", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckboxCases.choresRefused);

      yield* play.click(box("Done: Set the table"));
      yield* play.expect(box("Done: Set the table")).toHaveAttribute("aria-checked", "false");
      yield* play.click(box("Done: Pack school bag"));
      yield* play.expect(box("Done: Pack school bag")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(status).toHaveText("Sent: table true, bag false");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("ticks a chore without opening its row", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckboxCases.chores);

      yield* play.click(box("Done: Set the table"));
      yield* play.expect(status).toHaveText("Sent: table true");
      yield* play.click(HtmlLocator.role("button", { name: "Set the table" }));
      yield* play.expect(status).toHaveText("Sent: table true, open table");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("cancels Enter, so it neither ticks nor opens the row", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckboxCases.chores);

      yield* play.keydown(box("Done: Set the table"), "Enter");
      yield* play.expect(box("Done: Set the table")).toHaveAttribute("aria-checked", "false");
      yield* play.expect(status).toHaveText("Sent:");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("draws every use in the showcase under distinct keys", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CheckboxShowcase, {});

      yield* play.expect(box("Done: Water the plants")).toExist();
      yield* play.expect(box("Done: Buy milk")).toExist();
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
