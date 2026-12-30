import { describe, it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Toaster, ToasterRelay } from "effect/ui/kit";
import { Locator, TestHost } from "effect/ui/testing";
import { showToast, ToastRegion } from "../../../src/components/ui/toast.ts";
import { ToastCases } from "./toast.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const toast = (name: string) => HtmlLocator.role("dialog", { name });

const urgent = (name: string) => HtmlLocator.role("alertdialog", { name });

const image = (name: string) => HtmlLocator.role("img", { name });

const toasts = Locator.attr("data-toast-root");

const limited = Locator.attr("data-limited");

const ending = Locator.attr("data-ending-style");

const staying = Locator.and(toasts, Locator.not(ending));

const synced = showToast({ id: "sync", title: "Calendar synced", tone: "success" });

const PostsOnStart = Layer.effectDiscard(
  Effect.flatMap(Toaster, (toaster) => toaster.add(synced.toast)),
);

const Relayed = Html.component({
  name: "ToastRelayedApp",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
})
  .make({
    init: () => ({}),
    update: {},
    view: (h) => ToastRegion(h, { children: [ToasterRelay(h, {})] }),
  })
  .pipe(Component.provide(Layer.provideMerge(PostsOnStart, Toaster.layer)));

const run = Effect.provide(TestHost.layer());

describe("Toast with the real kit", () => {
  it.effect("draws an empty named region and no toast until one is posted", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ToastCases.tones);

      yield* play.expect(HtmlLocator.role("region", { name: "Notifications" })).toExist();
      yield* play.expect(toasts).toBeAbsent();
    }).pipe(run),
  );

  it.effect("names each tone's toast by its title, and describes it by its detail", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ToastCases.tones);

      yield* play.click(button("Success with detail"));
      yield* play.expect(toast("Event added")).toHaveAttribute("aria-describedby", /.+/);
      yield* play.expect(image("Success")).toExist();
      yield* play.click(button("Danger toast"));
      yield* play.expect(urgent("Couldn't save that chore")).toExist();
      yield* play.expect(image("Error")).toExist();
      yield* play.click(button("Loading toast"));
      yield* play.expect(toast("Importing calendar…")).toExist();
      yield* play.expect(image("In progress")).toExist();
    }).pipe(run),
  );

  it.effect("replaces the toast with the same id, then closes it by id", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ToastCases.saving);

      yield* play.click(button("Start saving"));
      yield* play.click(button("Fail saving"));
      yield* play.expect(toasts).toHaveCount(1);
      yield* play.expect(urgent("Couldn't save that chore")).toExist();
      yield* play.click(button("Finish saving"));
      yield* play.expect(toasts).toHaveCount(1);
      yield* play.expect(toast("Saved")).toExist();
      yield* play.click(button("Drop saving"));
      yield* play.expect(ending).toHaveCount(1);
    }).pipe(run),
  );

  it.effect("closes from Dismiss", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ToastCases.tones);

      yield* play.click(button("Danger toast"));
      yield* play.click(button("Dismiss"));
      yield* play.expect(ending).toHaveCount(1);
    }).pipe(run),
  );

  it.effect(
    "closes plain and success toasts after five seconds, and no danger or loading one",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ToastCases.tones);

        yield* play.click(button("Success toast"));
        yield* play.click(button("Plain toast"));
        yield* TestClock.adjust(4999);
        yield* play.expect(ending).toHaveCount(0);
        yield* TestClock.adjust(1);
        yield* play.expect(ending).toHaveCount(2);
        yield* play.click(button("Danger toast"));
        yield* play.click(button("Loading toast"));
        yield* TestClock.adjust("1 hour");
        yield* play.expect(urgent("Couldn't save that chore")).toExist();
        yield* play.expect(staying).toHaveCount(2);
      }).pipe(run),
  );

  it.effect("starts the five seconds again when a toast is replaced", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ToastCases.saving);

      yield* play.click(button("Start saving"));
      yield* TestClock.adjust(60_000);
      yield* play.click(button("Finish saving"));
      yield* TestClock.adjust(4999);
      yield* play.expect(ending).toHaveCount(0);
      yield* TestClock.adjust(1);
      yield* play.expect(ending).toHaveCount(1);
    }).pipe(run),
  );

  it.effect("shows three, and keeps at most three more waiting, errors first", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ToastCases.many);

      yield* play.click(button("Post four"));
      yield* play.expect(staying).toHaveCount(4);
      yield* play.expect(limited).toHaveCount(1);
      yield* play.click(button("Post twelve"));
      yield* play.expect(staying).toHaveCount(6);
      yield* play
        .expect(Locator.and(staying, limited, Locator.attr("role", "alertdialog")))
        .toHaveCount(3);
    }).pipe(run),
  );

  it.effect("starts a waiting confirmation’s five seconds when it reaches the visible stack", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ToastCases.tones);

      yield* play.click(button("Plain toast"));
      yield* play.click(button("Loading toast"));
      yield* play.click(button("Danger toast"));
      yield* play.click(button("Danger with detail"));
      yield* play.expect(limited).toHaveCount(1);
      yield* TestClock.adjust(60_000);
      yield* play.expect(ending).toHaveCount(0);
      yield* play.click(Locator.inside(toast("Importing calendar…"), button("Dismiss")));
      yield* play.expect(limited).toHaveCount(0);
      yield* TestClock.adjust(4999);
      yield* play.expect(ending).toHaveCount(1);
      yield* TestClock.adjust(1);
      yield* play.expect(ending).toHaveCount(2);
    }).pipe(run),
  );

  it.effect("relays what a service posts with the kit's Toaster", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Relayed, {});

      yield* play.expect(toast("Calendar synced")).toExist();
    }).pipe(run),
  );
});
