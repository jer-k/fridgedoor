import { expect, it } from "@effect/vitest";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Effect } from "effect";
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { ListMembers } from "#members/queries/list-members";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import {
  CalendarSettingsMessage as Message,
  CalendarSettingsNoDeps,
  RefreshCalendars,
  RefreshIcsSubscription,
} from "#calendars/components/calendar-settings";

const family: typeof StoredCalendar.Type = {
  value: { id: "family", name: "Family", colour: "#27634c", timeZone: "UTC" },
  source: "local",
  ownerId: null,
  version: "original",
};

const ada = { id: "ada", name: "Ada", colour: "#27634c", version: "1" };

const button = (name: string) => HtmlLocator.role("button", { name });

it.effect("uses the Orchard accent for unsupported stored colours", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false, timeZone: "UTC" });

    scene
      .loaded("members", [])
      .loaded("calendars", [{ ...family, value: { ...family.value, colour: "unknown" } }]);
    scene.expect(Locator.attr("class", "member-colour")).toHaveStyle({
      "background-color": "var(--fd-orchard-accent)",
    });
  }),
);

it.effect("lists imported calendars with visible source and safe sync status", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false, timeZone: "UTC" });

    const sync = {
      enabled: true,
      pollIntervalSeconds: 900,
      lastSyncAt: null,
      lastError: "Private diagnostic with https://feed.example/secret",
      nextAttemptAt: null,
    };

    scene.loaded("members", []).loaded("calendars", [
      { ...family, value: { ...family.value, id: "ics", name: "School" }, source: "ics", sync },
      {
        ...family,
        value: { ...family.value, id: "google", name: "Work" },
        source: "google",
        google: { accountId: "private@example.test", calendarId: "private provider ID" },
        sync: { ...sync, lastError: null, lastSyncAt: "2026-12-10T20:00:00Z" },
      },
      {
        ...family,
        value: { ...family.value, id: "caldav", name: "Club" },
        source: "caldav",
        caldav: { accountId: "private CalDAV account", href: "https://caldav.example/secret" },
        sync: { ...sync, enabled: false },
      },
    ]);

    for (const label of [
      "ICS subscription",
      "Google Calendar",
      "CalDAV",
      "Read only",
      "Sync needs attention",
      "Synced",
      "Sync paused",
    ]) {
      scene.expect(Locator.text(label)).toExist();
    }

    scene.expect(button("Change owner for School")).toBeDisabled(false);
    scene.expect(button("Refresh now for School")).toBeDisabled(false);

    for (const name of ["Work", "Club"]) {
      scene.expect(button(`Change owner for ${name}`)).toBeAbsent();
      scene.expect(button(`Refresh now for ${name}`)).toBeAbsent();
    }

    for (const detail of [
      "https://",
      "Private diagnostic",
      "private@example",
      "private provider ID",
      "private CalDAV account",
    ]) {
      scene.expect(Locator.text(detail)).toBeAbsent();
    }
  }),
);

it.effect.each(["Asia/Tokyo", "America/Los_Angeles", null] as const)(
  "formats the last successful sync with the household time zone %s",
  (timeZone) =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false, timeZone });
      scene.loaded("members", []);
      const lastSyncAt = "2026-12-10T20:00:00Z";

      scene.loaded("calendars", [
        {
          ...family,
          source: "ics",
          sync: {
            enabled: true,
            pollIntervalSeconds: 600,
            lastSyncAt,
            lastError: null,
            nextAttemptAt: null,
          },
        },
      ]);

      const timestamp = Locator.attr("datetime", new Date(lastSyncAt).toISOString());

      if (timeZone === null) {
        scene.expect(timestamp).toBeAbsent();
      } else {
        scene.expect(timestamp).toHaveText(
          new Intl.DateTimeFormat(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone,
          }).format(Date.parse(lastSyncAt)),
        );
      }
    }),
);

it.effect(
  "allows a paused ICS subscription to refresh and retry without changing its settings",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false, timeZone: "UTC" });

      const sync = {
        enabled: false,
        pollIntervalSeconds: 600,
        lastSyncAt: "2026-12-10T20:00:00Z",
        lastError: null,
        nextAttemptAt: null,
      };

      const school = { ...family, source: "ics" as const, sync };
      const id = school.value.id;
      const refresh = button("Refresh now for Family");

      scene.loaded("members", [ada]).loaded("calendars", [school]);
      scene.expect(Locator.text("Sync paused")).toExist();
      scene.expect(Locator.attr("datetime", new Date(sync.lastSyncAt).toISOString())).toExist();
      scene.click(refresh).expectExact(RefreshIcsSubscription.make({ id }));
      scene
        .expect(Locator.attr("aria-disabled", "true"))
        .toHaveAccessibleName("Refresh now for Family");
      scene.expect(Locator.text("Refreshing subscription…")).toExist();
      scene.resolve(
        RefreshIcsSubscription,
        Message.FinishedRefreshSubscription({ id, outcome: "feed" }),
      );
      scene.loaded("calendars", [
        { ...school, sync: { ...sync, lastError: "Private diagnostic" } },
      ]);
      scene.expect(Locator.text("Saved events are still available.")).toExist();
      scene.expect(Locator.text("Sync needs attention")).toExist();

      scene.click(refresh).expectExact(RefreshIcsSubscription.make({ id }));
      scene.resolve(
        RefreshIcsSubscription,
        Message.FinishedRefreshSubscription({ id, outcome: "synced" }),
      );
      scene.loaded("calendars", [school]);
      scene.expect(Locator.text("Refresh complete.")).toExist();
      scene.expect(Locator.text("Sync paused")).toExist();
      scene.expect(Locator.text("Sync needs attention")).toBeAbsent();
    }),
);

it.effect("reports a failed refresh through a stale read and clears it after a newer sync", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: true, timeZone: "UTC" });

    const sync = {
      enabled: true,
      pollIntervalSeconds: 600,
      lastSyncAt: "2026-12-10T20:00:00Z",
      lastError: null,
      nextAttemptAt: "2026-12-10T20:10:00Z",
    };

    const school = { ...family, source: "ics" as const, sync };
    const warning = Locator.text("Sync needs attention");
    const feedback = Locator.text("Saved events are still available.");

    scene.loaded("members", []).loaded("calendars", [school]);
    scene.click(button("Refresh now for Family")).expectExact(RefreshIcsSubscription);
    scene
      .resolve(
        RefreshIcsSubscription,
        Message.FinishedRefreshSubscription({ id: family.value.id, outcome: "feed" }),
      )
      .waitExpired(RefreshIcsSubscription);
    scene.expect(feedback).toExist();
    scene.expect(warning).toExist();
    scene.expect(Locator.text("Synced")).toBeAbsent();

    scene
      .subscription("changes", Message.ReceivedHouseholdChange())
      .resolve(RefreshCalendars, Component.noop)
      .loaded("calendars", [{ ...school, sync: { ...sync, lastSyncAt: "2026-12-10T20:01:00Z" } }]);
    scene.expect(feedback).toBeAbsent();
    scene.expect(warning).toBeAbsent();
    scene.expect(Locator.text("Synced")).toExist();
  }),
);

it.effect("refreshes the calendar, occurrence and owner queries on household changes", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: true, timeZone: "UTC" });

    scene.loaded("calendars", []).loaded("members", []);
    scene
      .subscription("changes", Message.ReceivedHouseholdChange())
      .expectExact(RefreshCalendars.make({}))
      .resolve(RefreshCalendars, Component.noop)
      .loaded("calendars", [])
      .loaded("members", []);
    expect(RefreshCalendars.make({}).invalidates).toEqual([
      ListCalendars,
      ListEventOccurrences,
      ListMembers,
    ]);
  }),
);
