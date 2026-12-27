import { it } from "@effect/vitest";
import { defaultReminderOptions } from "@fridgedoor/domain/reminders";
import { Deferred, Effect, Layer } from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { SettingsPage } from "../../src/pages/settings.ts";

const displayId = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";

const access = "/api/admin/access";

const timeZone = "/api/household/time-zone";

const members = "/api/members";

const calendars = "/api/calendars";

const feeds = "/api/ics-feed-aliases";

const weather = "/api/weather/settings";

const reminders = `/api/displays/${displayId}/reminders/settings`;

const readyZone = {
  saved: { timeZone: null, version: 0 },
  deviceTimeZone: "UTC",
  waiting: false,
  failed: false,
};

const waitingZone = { ...readyZone, saved: null, waiting: true };

const props = { displayId, timeZone: "UTC", householdTimeZone: readyZone };

const responses = {
  [members]: [{ id: "ada", name: "Ada", colour: "#27634c", version: "1" }],
  [calendars]: [],
  [feeds]: [],
  [weather]: { version: 0, unit: "celsius", location: null, canConfigure: false },
  [reminders]: { id: displayId, version: 0, ...defaultReminderOptions },
};

const reviewStars = HtmlLocator.role("button", { name: "Review stars" });

const showHousehold = HtmlLocator.role("button", { name: "Show household settings" });

const editMember = HtmlLocator.role("button", { name: "Edit Ada" });

const zone = HtmlLocator.role("combobox", { name: "Time zone" });

const heldNote = Locator.text("Household settings didn’t all load in time.");

function settingsWithReadHeld(path: string, mode: "disabled" | "protected" = "disabled") {
  return Effect.gen(function* () {
    const answer = yield* Deferred.make<"success" | "failure">();
    let failed = false;

    const http = HttpClient.make((request, url) =>
      Effect.gen(function* () {
        if (url.pathname === path && (yield* Deferred.await(answer)) === "failure" && !failed) {
          failed = true;

          return yield* new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, description: "Read failed" }),
          });
        }

        const body =
          url.pathname === access
            ? { mode }
            : Object.entries(responses).find(([key]) => key === url.pathname)?.[1];

        const response =
          body === undefined ? new Response(null, { status: 404 }) : Response.json(body);

        return HttpClientResponse.fromWeb(request, response);
      }),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    return {
      release: Deferred.succeed(answer, "success"),
      fail: Deferred.succeed(answer, "failure"),
      layer: Layer.succeed(HttpClient.HttpClient, http).pipe(Layer.provideMerge(TestHost.layer())),
    };
  });
}

for (const [name, path] of [
  ["administrator access", access],
  ["the member list", members],
  ["the household time zone", timeZone],
] as const) {
  it.effect(`holds household cards when ${name} misses the shared two-second deadline`, () =>
    Effect.gen(function* () {
      const read = yield* settingsWithReadHeld(path);

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, {
          ...props,
          householdTimeZone: path === timeZone ? waitingZone : readyZone,
        });

        yield* play.expect(reviewStars).toBeAbsent();
        yield* TestClock.adjust(1999);
        yield* play.expect(reviewStars).toBeAbsent();
        yield* TestClock.adjust(1);
        yield* play.expect(reviewStars).toExist();
        yield* play.expect(showHousehold).toExist();
        yield* play.expect(heldNote).toExist();

        yield* read.release;
        play.root.setProps(props);
        yield* play.expect(editMember).toBeAbsent();
        yield* play.expect(zone).toBeAbsent();

        const accessNote = Locator.text("Administration is off.");

        if (path === access) yield* play.expect(accessNote).toBeAbsent();
        else yield* play.expect(accessNote).toExist();

        yield* play.click(showHousehold);
        yield* play.expect(editMember).toExist();
        yield* play.expect(zone).toBeDisabled(false);
        yield* play.expect(showHousehold).toBeAbsent();
      }).pipe(Effect.provide(read.layer));
    }),
  );
}

for (const [name, path] of [
  ["calendar", calendars],
  ["ICS feed alias", feeds],
  ["member", members],
  ["weather", weather],
  ["reminder", reminders],
] as const) {
  it.effect(`waits for the ${name} read before revealing the lower cards`, () =>
    Effect.gen(function* () {
      const read = yield* settingsWithReadHeld(path, path === members ? "protected" : "disabled");

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, props);
        yield* play.expect(reviewStars).toBeAbsent();
        yield* read.release;
        yield* play.expect(reviewStars).toExist();
        yield* play.expect(showHousehold).toBeAbsent();
      }).pipe(Effect.provide(read.layer));
    }),
  );
}

for (const [name, path, message] of [
  ["calendar", calendars, "Couldn’t load calendars."],
  ["weather", weather, "Couldn’t load weather settings."],
  ["reminder", reminders, "Couldn’t load reminder settings."],
] as const) {
  it.effect(`draws the lower cards at the deadline when the ${name} read is pending`, () =>
    Effect.gen(function* () {
      const read = yield* settingsWithReadHeld(path);

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, props);
        yield* play.expect(zone).toBeDisabled(false);
        yield* TestClock.adjust(1999);
        yield* play.expect(reviewStars).toBeAbsent();
        yield* TestClock.adjust(1);
        yield* play.expect(reviewStars).toExist();
        yield* play.expect(editMember).toExist();
        yield* play.expect(showHousehold).toBeAbsent();
        yield* play.expect(heldNote).toBeAbsent();
      }).pipe(Effect.provide(read.layer));
    }),
  );

  it.effect(`draws the lower cards immediately when the ${name} read fails`, () =>
    Effect.gen(function* () {
      const read = yield* settingsWithReadHeld(path);

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, props);
        yield* play.expect(reviewStars).toBeAbsent();
        yield* read.fail;
        yield* play.expect(reviewStars).toExist();
        yield* play.expect(editMember).toExist();
        yield* play.expect(showHousehold).toBeAbsent();
        yield* play.expect(heldNote).toBeAbsent();
        yield* play.expect(Locator.text(message)).toExist();
      }).pipe(Effect.provide(read.layer));
    }),
  );
}

it.effect("uses one two-second deadline for pending lower and household cards", () =>
  Effect.gen(function* () {
    const read = yield* settingsWithReadHeld(calendars);

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, { ...props, householdTimeZone: waitingZone });
      yield* play.expect(reviewStars).toBeAbsent();
      yield* TestClock.adjust(1999);
      yield* play.expect(reviewStars).toBeAbsent();
      yield* TestClock.adjust(1);
      yield* play.expect(showHousehold).toExist();
      yield* play.expect(reviewStars).toExist();
    }).pipe(Effect.provide(read.layer));
  }),
);

for (const [name, path] of [
  ["administrator access", access],
  ["the member list", members],
  ["the household time zone", timeZone],
] as const) {
  it.effect(`keeps household cards held after ${name} recovers from a failed read`, () =>
    Effect.gen(function* () {
      const read = yield* settingsWithReadHeld(path);

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, {
          ...props,
          householdTimeZone: path === timeZone ? waitingZone : readyZone,
        });

        yield* play.expect(reviewStars).toBeAbsent();
        yield* read.fail;

        if (path === timeZone) {
          play.root.setProps({
            ...props,
            householdTimeZone: { ...waitingZone, waiting: false, failed: true },
          });
        }

        yield* play.expect(reviewStars).toExist();
        yield* play.expect(showHousehold).toExist();

        if (path === timeZone) play.root.setProps(props);
        else yield* TestClock.adjust("5 seconds");
        yield* play.expect(editMember).toBeAbsent();
        yield* play.expect(zone).toBeAbsent();
        yield* play.click(showHousehold);
        yield* play.expect(editMember).toExist();
        yield* play.expect(zone).toBeDisabled(false);
      }).pipe(Effect.provide(read.layer));
    }),
  );
}
