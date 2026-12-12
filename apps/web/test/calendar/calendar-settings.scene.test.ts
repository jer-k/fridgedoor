import { expect, it } from "@effect/vitest";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Effect } from "effect";
import { ListCalendars, ListEventOccurrences } from "../../src/queries/calendar.ts";
import { ListMembers } from "../../src/queries/list-members.ts";
import { Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import {
  CalendarSettingsMessage as Message,
  CalendarSettingsNoDeps,
  RefreshCalendars,
  SaveCalendar,
} from "../../src/calendar/calendar-settings.ts";
import { CalendarReadFailed } from "../../src/queries/calendar.ts";

const family: typeof StoredCalendar.Type = {
  value: { id: "family", name: "Family", colour: "#27634c", timeZone: "UTC" },
  source: "local",
  ownerId: null,
  version: "original",
};

const ada = { id: "ada", name: "Ada", colour: "#27634c", version: "1" };

const kit = { id: "kit", name: "Kit", colour: "#ba5c46", version: "1" };

const calendarName = HtmlLocator.role("textbox", { name: "Calendar name" });

const owner = HtmlLocator.role("combobox", { name: "Owner" });

const zone = HtmlLocator.role("combobox", { name: "Time zone" });

const button = (name: string) => HtmlLocator.role("button", { name });

it.effect(
  "defaults to the device zone, validates the name and keeps the creation draft on reconnect",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: true });

      scene.loaded("calendars", []).loaded("members", [ada]);
      scene.click(button("Add calendar")).resolve(HtmlCommand.Focus, { found: true });
      scene.expect(zone).toHaveValue(Intl.DateTimeFormat().resolvedOptions().timeZone);
      scene.expect(owner).toHaveValue("");
      scene
        .click(button("Create calendar"))
        .expect(Locator.text("Enter a calendar name."))
        .toExist();
      scene
        .type(calendarName, "Holidays")
        .change(zone, { value: "Europe/Paris" })
        .change(owner, { value: ada.id });
      scene
        .click(button("Create calendar"))
        .expectExact(SaveCalendar)
        .resolve(SaveCalendar, Message.FailedSaveCalendar({ issue: "unconfirmed" }));

      scene.loadFailed("calendars", new CalendarReadFailed()).loaded("members", [ada]);
      scene
        .click(button("Refresh calendars and owners"))
        .expectExact(RefreshCalendars.make({}))
        .resolve(RefreshCalendars, Component.noop);
      scene.loaded("calendars", []).loaded("members", [ada]);

      scene.expect(calendarName).toHaveValue("Holidays");
      scene.expect(zone).toHaveValue("Europe/Paris");
      scene.expect(owner).toHaveValue(ada.id);
      scene.expect(Locator.text("Your changes are still here")).toExist();
      scene.click(button("Create calendar")).expectExact(SaveCalendar);
      scene
        .resolve(SaveCalendar, Message.SucceededSaveCalendar())
        .waitExpired(SaveCalendar)
        .resolve(HtmlCommand.Focus, { found: true });
      scene.expect(Locator.text("Calendar created.")).toExist();
    }),
);

it.effect(
  "keeps an owner selection and requires review before writing with refreshed metadata",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false });

      scene.loaded("calendars", [family]).loaded("members", [ada, kit]);
      scene.click(button("Change owner for Family")).resolve(HtmlCommand.Focus, { found: true });
      scene
        .change(owner, { value: ada.id })
        .click(button("Save owner"))
        .expectExact(
          SaveCalendar.make({ value: family.value, ownerId: ada.id, version: family.version }),
        );
      scene.resolve(SaveCalendar, Message.FailedSaveCalendar({ issue: "changed" }));

      const remote = {
        ...family,
        value: { ...family.value, name: "Family plans" },
        ownerId: kit.id,
        version: "latest",
      };

      scene.loaded("calendars", [remote]).loaded("members", [ada, kit]);
      scene.expect(Locator.text("Current owner: Kit")).toExist();
      scene.expect(owner).toHaveValue(ada.id);
      scene.expect(button("Save owner")).toBeDisabled();
      scene
        .click(button("Keep my selection on this version"))
        .resolve(HtmlCommand.Focus, { found: true });
      scene.expect(owner).toHaveValue(ada.id);
      scene
        .click(button("Save owner"))
        .expectExact(
          SaveCalendar.make({ value: remote.value, ownerId: ada.id, version: remote.version }),
        );
      scene
        .resolve(SaveCalendar, Message.SucceededSaveCalendar())
        .waitExpired(SaveCalendar)
        .resolve(HtmlCommand.Focus, { found: true });
    }),
);

it.effect("keeps a removed owner selection visible and lets the user select No owner", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false });
    const owned = { ...family, ownerId: ada.id };

    scene.loaded("calendars", [owned]).loaded("members", [ada, kit]);
    scene.click(button("Change owner for Family")).resolve(HtmlCommand.Focus, { found: true });
    scene.change(owner, { value: kit.id }).loaded("members", [ada]);
    scene.expect(owner).toHaveValue(kit.id);
    scene.expect(Locator.text("Unavailable member")).toExist();
    scene.expect(button("Save owner")).toBeDisabled();
    scene
      .change(owner, { value: "" })
      .click(button("Save owner"))
      .expectExact(
        SaveCalendar.make({ value: owned.value, ownerId: null, version: owned.version }),
      );
    scene
      .resolve(SaveCalendar, Message.SucceededSaveCalendar())
      .waitExpired(SaveCalendar)
      .resolve(HtmlCommand.Focus, { found: true });
  }),
);

it.effect("uses the Orchard accent for unsupported stored colours", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false });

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
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false });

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

    for (const name of ["School", "Work", "Club"]) {
      scene.expect(button(`Change owner for ${name}`)).toBeAbsent();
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

it.effect("refreshes the calendar, occurrence and owner queries on household changes", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: true });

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

it.effect("offers to close when another device already selected the same owner", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(CalendarSettingsNoDeps, { live: false });
    scene.loaded("calendars", [family]).loaded("members", [ada, kit]);
    scene.click(button("Change owner for Family")).resolve(HtmlCommand.Focus, { found: true });
    scene.change(owner, { value: ada.id });
    scene.loaded("calendars", [{ ...family, ownerId: ada.id, version: "updated" }]);
    scene.expect(Locator.text("already has your selected owner")).toExist();
    scene.expect(button("Save owner")).toBeDisabled();
    scene.expect(button("Keep my selection on this version")).toBeAbsent();
    scene.click(button("Close")).resolve(HtmlCommand.Focus, { found: true });
    scene.expect(button("Save owner")).toBeAbsent();
  }),
);
