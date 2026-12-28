import { expect, it } from "@effect/vitest";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { CalendarSettings } from "../../src/calendar/calendar-settings.ts";
import { calendarServer, unavailable } from "./calendar-server.ts";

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

const pick = (
  play: Pick<HtmlPlay.HtmlPlay<unknown, unknown, never>, "click">,
  box: typeof owner,
  name: string,
) => play.click(box).pipe(Effect.andThen(play.click(HtmlLocator.role("option", { name }))));

const answered =
  (status = 200) =>
  () =>
    Effect.succeed(Response.json(family, { status }));

it.effect(
  "defaults to the device zone, validates the name and keeps the creation draft on reconnect",
  () => {
    const server = calendarServer();
    server.members = [ada];

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CalendarSettings, {
        live: false,
        timeZone: "UTC",
        headingLevel: 3,
      });

      yield* play.expect(HtmlLocator.role("heading", { name: "Calendars", level: 3 })).toExist();
      yield* play.click(button("Add calendar"));
      yield* play.expect(HtmlLocator.role("heading", { name: "Add calendar", level: 4 })).toExist();
      yield* play.expect(zone).toHaveText("UTC");
      yield* play.expect(owner).toHaveText("No owner");
      yield* play.click(button("Create calendar"));
      yield* play.expect(Locator.text("Enter a calendar name.")).toExist();
      yield* play.type(calendarName, "Holidays");
      yield* pick(play, zone, "Europe/Paris");
      yield* pick(play, owner, "Ada");

      server.answer(() =>
        Effect.sync(() => {
          server.calendarsFail = true;

          return unavailable();
        }),
      );
      yield* play.click(button("Create calendar"));
      yield* play.expect(button("Refresh calendars and owners")).toExist();
      server.calendarsFail = false;
      yield* play.click(button("Refresh calendars and owners"));

      yield* play.expect(calendarName).toHaveValue("Holidays");
      yield* play.expect(zone).toHaveText("Europe/Paris");
      yield* play.expect(owner).toHaveText("Ada");
      yield* play.expect(Locator.text("Your changes are still here")).toExist();
      server.answer(answered(201));
      yield* play.click(button("Create calendar"));
      yield* play.expect(Locator.text("Calendar created.")).toExist();
      expect(server.writes).toHaveLength(2);
      expect(server.writes[1]).toEqual(server.writes[0]);
    }).pipe(Effect.provide([server.layer, TestHost.layer()]));
  },
);

it.effect(
  "keeps an owner selection and requires review before writing with refreshed metadata",
  () => {
    const server = calendarServer();
    server.members = [ada, kit];
    server.calendars = [family];

    const remote = {
      ...family,
      value: { ...family.value, name: "Family plans" },
      ownerId: kit.id,
      version: "latest",
    };

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CalendarSettings, { live: false, timeZone: "UTC" });

      yield* play.click(button("Change owner for Family"));
      yield* pick(play, owner, "Ada");
      server.answer(() =>
        Effect.sync(() => {
          server.calendars = [remote];

          return unavailable();
        }),
      );
      yield* play.click(button("Save owner"));

      yield* play.expect(Locator.text("Current owner: Kit")).toExist();
      yield* play.expect(owner).toHaveText("Ada");
      yield* play.expect(button("Save owner")).toHaveAttribute("aria-disabled", "true");
      yield* play.click(button("Keep my selection on this version"));
      yield* play.expect(owner).toHaveText("Ada");
      server.answer(answered());
      yield* play.click(button("Save owner"));
      yield* play.expect(Locator.text("Calendar owner saved.")).toExist();
      expect(server.writes.map(({ body }) => body)).toEqual([
        { source: "local", value: family.value, ownerId: ada.id, version: "original" },
        { source: "local", value: remote.value, ownerId: ada.id, version: "latest" },
      ]);
    }).pipe(Effect.provide([server.layer, TestHost.layer()]));
  },
);

it.effect("keeps a removed owner selection visible and lets the user select No owner", () => {
  const server = calendarServer();
  const owned = { ...family, ownerId: ada.id };
  server.members = [ada, kit];
  server.calendars = [owned];

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(CalendarSettings, { live: false, timeZone: "UTC" });

    yield* play.click(button("Change owner for Family"));
    yield* pick(play, owner, "Kit");
    server.answer(() =>
      Effect.sync(() => {
        server.members = [ada];

        return unavailable();
      }),
    );
    yield* play.click(button("Save owner"));

    yield* play.expect(owner).toHaveText("Unavailable member");
    yield* play.expect(button("Save owner")).toHaveAttribute("aria-disabled", "true");
    yield* pick(play, owner, "No owner");
    server.answer(answered());
    yield* play.click(button("Save owner"));
    yield* play.expect(Locator.text("Calendar owner saved.")).toExist();
    expect(server.writes[1]?.body).toEqual({
      source: "local",
      value: owned.value,
      ownerId: null,
      version: owned.version,
    });
  }).pipe(Effect.provide([server.layer, TestHost.layer()]));
});

it.effect("offers to close when another device already selected the same owner", () => {
  const server = calendarServer();
  server.members = [ada, kit];
  server.calendars = [family];

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(CalendarSettings, { live: false, timeZone: "UTC" });

    yield* play.click(button("Change owner for Family"));
    yield* pick(play, owner, "Ada");
    server.answer(() =>
      Effect.sync(() => {
        server.calendars = [{ ...family, ownerId: ada.id, version: "updated" }];

        return unavailable();
      }),
    );
    yield* play.click(button("Save owner"));

    yield* play.expect(Locator.text("already has your selected owner")).toExist();
    yield* play.expect(button("Save owner")).toHaveAttribute("aria-disabled", "true");
    yield* play.expect(button("Keep my selection on this version")).toBeAbsent();
    yield* play.click(button("Close"));
    yield* play.expect(button("Save owner")).toBeAbsent();
    yield* play.expect(button("Change owner for Family")).toBeFocused();
  }).pipe(Effect.provide([server.layer, TestHost.layer()]));
});

it.effect("sends one request for a repeated press while the first is being saved", () => {
  const server = calendarServer();

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(CalendarSettings, { live: false, timeZone: "UTC" });

    yield* play.click(button("Add calendar"));
    yield* play.type(calendarName, "Holidays");
    server.answer(() => Effect.never);
    yield* play.click(button("Create calendar"));
    yield* play.expect(button("Create calendar")).toHaveAttribute("aria-disabled", "true");
    yield* play.click(button("Create calendar"));
    yield* play.expectIgnored();
    expect(server.writes).toHaveLength(1);
  }).pipe(Effect.provide([server.layer, TestHost.layer()]));
});
