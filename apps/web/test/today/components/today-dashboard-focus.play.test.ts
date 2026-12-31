// @vitest-environment happy-dom
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { ListMembers } from "#members/queries/list-members";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { expect, it } from "@effect/vitest";
import { Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { Component } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { HtmlLocator } from "effect/ui/html/testing";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import {
  RefreshToday,
  TodayDashboardNoDeps,
  WriteTodayChore,
} from "#today/components/today-dashboard";
import {
  emptyCountdowns,
  emptyDepartures,
  emptyDinner,
  noWeather,
  timed,
} from "./today-fixtures.ts";

it.effect("returns focus to the current trigger when the selected event changes position", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-02T18:00:00Z"));
    const changes = yield* Queue.unbounded<"changed">();
    const first = timed("School pickup", "2026-12-02T18:15:00Z", "2026-12-02T18:45:00Z");
    const library = timed("Library visit", "2026-12-02T18:30:00Z", "2026-12-02T19:00:00Z");
    let events = [first, library];
    const container = document.createElement("div");
    document.body.append(container);
    yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

    const dashboard = TodayDashboardNoDeps.pipe(
      Component.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          WriteTodayChore.toLayer(() => Effect.die("Unexpected chore write")),
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
          ListCalendars.toLayer(() =>
            Effect.succeed([
              {
                value: { id: "family", name: "Family", colour: "#27634c", timeZone: "UTC" },
                ownerId: null,
                source: "local",
                version: "1",
              },
            ]),
          ),
          ListMembers.toLayer(() => Effect.succeed([])),
          ListEventOccurrences.toLayer(() => Effect.sync(() => events)),
          ListTaskOccurrences.toLayer(() => Effect.succeed([])),
        ),
      ),
    );

    yield* BrowserHost.mountEffect(
      dashboard,
      { timeZone: "UTC", locale: "en-US", density: "wall" },
      container,
      { head: false },
    );

    const row = () =>
      HtmlLocator.getByRole(container, "button", { name: /Library visit/, hidden: true });

    const hero = () =>
      HtmlLocator.getByRole(container, "button", { name: "View event details", hidden: true });

    const dialog = () => HtmlLocator.getByRole(container, "dialog", { name: "Library visit" });
    const close = () => HtmlLocator.getByRole(dialog(), "button", { name: "Close" });
    const title = () => HtmlLocator.getByRole(dialog(), "heading", { name: "Library visit" });

    yield* Effect.promise(() =>
      expect.poll(() => row().getAttribute("aria-expanded")).toBe("false"),
    );
    const originalRowId = row().id;
    row().click();
    yield* Effect.promise(() => expect.poll(() => document.activeElement === title()).toBe(true));
    const popupId = dialog().id;
    expect(row().getAttribute("aria-controls")).toBe(popupId);

    events = [library];
    yield* Queue.offer(changes, "changed");
    yield* Effect.promise(() =>
      expect.poll(() => hero().getAttribute("aria-controls")).toBe(popupId),
    );
    expect(document.getElementById(originalRowId)).toBeNull();
    expect(dialog().id).toBe(popupId);
    close().click();
    yield* Effect.promise(() => expect.poll(() => document.activeElement).toBe(hero()));

    hero().click();
    yield* Effect.promise(() => expect.poll(() => document.activeElement === title()).toBe(true));
    events = [first, library];
    yield* Queue.offer(changes, "changed");
    yield* Effect.promise(() =>
      expect.poll(() => row().getAttribute("aria-controls")).toBe(popupId),
    );
    expect(hero().getAttribute("aria-expanded")).toBe("false");
    expect(row().id).toBe(originalRowId);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    yield* Effect.promise(() => expect.poll(() => document.activeElement).toBe(row()));
    expect(row().getAttribute("aria-expanded")).toBe("false");
  }),
);
