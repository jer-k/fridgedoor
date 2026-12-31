import { expect, it } from "@effect/vitest";
import { ListKitchenTimers } from "#kitchen-timers/queries/list-kitchen-timers";
import { Data, Effect } from "effect";
import type { Component } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { KitchenTimers } from "#kitchen-timers/components/kitchen-timers";
import { DimClock, newerVersion, timerHost, unit, version } from "./kitchen-timers-harness.ts";

const guard = Locator.attr("data-screensaver-timers");

const count = Locator.attr("class", "wall-night-finished-timers");

const button = (name: string) => HtmlLocator.role("button", { name });

const field = (name: string) => HtmlLocator.label(name);

const { ClickedAction } =
  Data.taggedEnum<
    Extract<Component.Message<typeof KitchenTimers>, { readonly _tag: "ClickedAction" }>
  >();

it.effect("samples both shifted deadlines and ignores an early wake on a sleeping clock", () =>
  Effect.gen(function* () {
    const host = yield* timerHost;

    yield* Effect.gen(function* () {
      host.nextRead({ lag: 2 * unit, offset: 2 * unit });
      const dim = yield* HtmlPlay.make(DimClock, { watching: true });
      yield* dim.expect(guard).toHaveAttribute("data-screensaver-timers", "blocked");
      yield* host.advance(2 * unit);
      yield* dim.expect(guard).toHaveAttribute("data-screensaver-timers", "clear");

      yield* host.sleepDevice(unit);
      yield* dim.expect(count).toBeAbsent();
      yield* dim.expect(guard).toHaveAttribute("data-screensaver-timers", "clear");

      yield* host.advance(unit);
      yield* dim.expect(count).toHaveText("1 timer finished");

      host.nextRead({ lag: 2 * unit });
      yield* host.signal("changed");
      yield* host.advance(2 * unit);
      yield* dim.expect(count).toHaveText("1 timer finished");
      yield* host.advance(2 * unit - 1);
      yield* dim.expect(count).toHaveText("1 timer finished");
      yield* host.advance(1);
      yield* dim.expect(count).toHaveText("2 timers finished");
      yield* dim.expect(guard).toHaveAttribute("data-screensaver-timers", "blocked");
    }).pipe(Effect.provide(host.tests));
  }),
);

it.effect(
  "drops the last snapshot when dim ends, blocks on failure and retries while watched",
  () =>
    Effect.gen(function* () {
      const host = yield* timerHost;

      yield* Effect.gen(function* () {
        const dim = yield* HtmlPlay.make(DimClock, { watching: true });
        yield* host.advance(6 * unit);
        yield* dim.expect(count).toHaveText("2 timers finished");
        dim.root.setProps({ watching: false });
        yield* TestHost.settle;
        expect(dim.root.entry(ListKitchenTimers, {})).toBeUndefined();

        host.remove(1);
        host.remove(2);
        host.nextRead({ status: 503 });
        dim.root.setProps({ watching: true });
        yield* dim.expect(guard).toHaveAttribute("data-screensaver-timers", "blocked");
        yield* dim.expect(count).toBeAbsent();
        expect(host.reads()).toBe(2);
        yield* host.advance(4999);
        expect(host.reads()).toBe(2);
        yield* host.advance(1);
        yield* dim.expect(guard).toHaveAttribute("data-screensaver-timers", "clear");
        expect(host.reads()).toBe(3);

        host.nextRead({ status: 503 });
        yield* host.signal("changed");
        yield* dim.expect(guard).toHaveAttribute("data-screensaver-timers", "blocked");
        yield* host.signal("ready");
        yield* dim.expect(guard).toHaveAttribute("data-screensaver-timers", "clear");
      }).pipe(Effect.provide(host.tests));
    }),
);

it.effect("rejects an early Dismiss and displays the newer running snapshot", () =>
  Effect.gen(function* () {
    const host = yield* timerHost;
    host.remove(2);
    host.nextRead({ lag: 2 * unit, offset: 2 * unit });
    host.writeStatus(409);

    yield* Effect.gen(function* () {
      const panel = yield* HtmlPlay.make(DimClock, { watching: true, panel: true });
      yield* host.advance(3 * unit);
      yield* panel.click(button("Kitchen timers"));
      yield* panel.expect(guard).toHaveAttribute("data-screensaver-timers", "blocked");

      yield* panel.click(button("Dismiss Oven"));
      expect(host.writes).toEqual([{ path: "/api/kitchen-timers/1/dismiss", body: { version } }]);
      yield* panel
        .expect(HtmlLocator.role("alert"))
        .toHaveText("The timer changed. Review the current timers before trying again.");
      yield* panel.expect(button("Pause Oven")).toExist();
      yield* panel.expect(button("Dismiss Oven")).toBeAbsent();
      yield* panel.expect(guard).toHaveAttribute("data-screensaver-timers", "clear");

      yield* host.advance(unit);
      yield* panel.expect(count).toHaveText("1 timer finished");
      yield* panel.expect(guard).toHaveAttribute("data-screensaver-timers", "blocked");
    }).pipe(Effect.provide(host.tests));
  }),
);

it.effect("retries the exact action and the exact generated start request", () =>
  Effect.gen(function* () {
    const host = yield* timerHost;

    yield* Effect.gen(function* () {
      const panel = yield* HtmlPlay.make(KitchenTimers, {});
      yield* panel.click(button("Kitchen timers"));
      host.revise();
      yield* panel.click(button("Pause Oven"));
      yield* panel.click(button("Retry timer change"));
      expect(host.writes).toEqual([
        { path: "/api/kitchen-timers/1/pause", body: { version } },
        { path: "/api/kitchen-timers/1/pause", body: { version } },
      ]);
      yield* panel.click(button("Stop retrying"));
      yield* panel.type(field("Timer name"), "Pasta");
      yield* panel.type(field("Minutes"), "0");
      yield* panel.type(field("Seconds"), "2");
      yield* panel.click(button("Start timer"));
      yield* panel.click(button("Retry timer change"));
      expect(host.writes[2]).toEqual({
        path: "/api/kitchen-timers",
        body: { id: expect.any(String), name: "Pasta", durationMs: 2000 },
      });
      expect(host.writes[3]).toEqual(host.writes[2]);
    }).pipe(Effect.provide(host.tests));
  }),
);

it.effect("blocks timer actions with an unsettled query, old version or mismatched state", () =>
  Effect.gen(function* () {
    const host = yield* timerHost;

    yield* Effect.gen(function* () {
      const panel = yield* HtmlPlay.make(KitchenTimers, {});
      yield* panel.click(button("Kitchen timers"));
      host.revise();
      host.nextRead({ lag: unit });
      yield* TestHost.setVisible(false);
      yield* TestHost.setVisible(true);
      yield* TestHost.settle;
      expect(panel.root.entry(ListKitchenTimers, {})?.fetch).toBe("running");

      panel.root.send(ClickedAction({ id: "1", action: "pause", version }));
      yield* TestHost.settle;
      expect(host.writes).toEqual([]);

      yield* host.advance(unit);
      panel.root.send(ClickedAction({ id: "1", action: "pause", version }));
      panel.root.send(ClickedAction({ id: "1", action: "resume", version: newerVersion }));
      yield* TestHost.settle;
      expect(host.writes).toEqual([]);
      yield* panel.click(button("Pause Oven"));
      expect(host.writes).toEqual([
        { path: "/api/kitchen-timers/1/pause", body: { version: newerVersion } },
      ]);
    }).pipe(Effect.provide(host.tests));
  }),
);
