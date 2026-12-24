import { expect, it } from "@effect/vitest";
import { Deferred, Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { IcsFeedSetup } from "../../src/calendar/ics-feed-setup.ts";
import { calendarServer, conflict, unavailable } from "./calendar-server.ts";

const school = { id: "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a", label: "School timetable" };

const club = { id: "d97a7a50-6f01-41aa-a41e-9808296beb9f", label: "Club calendar" };

const robin = { id: "robin", name: "Robin", colour: "#27634c", version: "1" };

const button = (name: string) => HtmlLocator.role("button", { name });

const open = button("Add ICS subscription");

const submit = button("Subscribe");

const feed = HtmlLocator.role("combobox", { name: "Feed" });

const owner = HtmlLocator.role("combobox", { name: "Owner" });

const zone = HtmlLocator.role("combobox", { name: "Time zone" });

const pick = (
  play: Pick<HtmlPlay.HtmlPlay<unknown, unknown, never>, "click">,
  box: typeof feed,
  name: string,
) => play.click(box).pipe(Effect.andThen(play.click(HtmlLocator.role("option", { name }))));

it.effect(
  "requires explicit feed and owner choices and repeats the same unconfirmed request",
  () => {
    const server = calendarServer();
    server.aliases = [school];
    server.members = [robin];

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(IcsFeedSetup, { defaultTimeZone: "America/Los_Angeles" });
      const answer = yield* Deferred.make<Response>();

      yield* play.click(open);
      yield* play.expect(feed).toHaveText("Choose a feed");
      yield* play.expect(owner).toHaveText("Choose an owner");
      yield* play.expect(zone).toHaveText("America/Los_Angeles");
      yield* play.expect(submit).toHaveAttribute("aria-disabled", "true");

      yield* pick(play, feed, "School timetable");
      yield* play.expect(submit).toHaveAttribute("aria-disabled", "true");
      yield* pick(play, owner, "Robin");
      yield* pick(play, zone, "Europe/Paris");
      server.answer(() => Deferred.await(answer));
      yield* play.click(submit);
      yield* play.expect(Locator.text("Confirming subscription…")).toExist();
      yield* play.click(submit);
      yield* play.expectIgnored();
      expect(server.writes).toHaveLength(1);
      server.aliases = [];
      yield* Deferred.succeed(answer, unavailable());

      yield* play.expect(Locator.text("Check the calendar list before trying again.")).toExist();
      server.aliases = [school];
      yield* play.click(button("Refresh choices"));
      yield* play.expect(Locator.text("Couldn’t confirm the subscription.")).toExist();
      yield* play.expect(owner).toHaveText("Robin");
      yield* play.expect(zone).toHaveText("Europe/Paris");
      yield* play.expect(owner).toBeDisabled();
      yield* play.expect(zone).toBeDisabled();
      server.answer(() => Effect.succeed(Response.json({})));
      yield* play.click(button("Retry subscription"));
      expect(server.writes[1]).toEqual(server.writes[0]);
      expect(server.writes[0]?.body).toEqual({ ownerId: robin.id, timeZone: "Europe/Paris" });
    }).pipe(Effect.provide([server.layer, TestHost.layer()]));
  },
);

it.effect("keeps owner and time zone through conflicts and a disappearing catalog", () => {
  const server = calendarServer();
  server.aliases = [school, club];
  server.members = [robin];

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(IcsFeedSetup, { defaultTimeZone: "UTC" });

    yield* play.click(open);
    yield* pick(play, feed, "School timetable");
    yield* pick(play, owner, "No owner");
    yield* pick(play, zone, "Europe/Paris");
    server.answer(() =>
      Effect.sync(() => {
        server.aliases = [];

        return conflict();
      }),
    );
    yield* play.click(submit);

    yield* play.expect(feed).toBeAbsent();
    yield* play.expect(open).toBeAbsent();
    yield* play
      .expect(Locator.text("No feeds are available. Your choices are still here."))
      .toExist();
    server.aliases = [club];
    yield* play.click(button("Refresh choices"));
    yield* play.expect(Locator.text("A calendar already uses this feed.")).toExist();
    yield* play.expect(submit).toHaveAttribute("aria-disabled", "true");
    yield* play.expect(feed).toHaveText("Unavailable feed");
    yield* play.expect(owner).toHaveText("No owner");
    yield* play.expect(zone).toHaveText("Europe/Paris");
    server.answer(() => Effect.sync(() => new Response(null, { status: 404 })));
    yield* pick(play, feed, "Club calendar");
    yield* play.expect(submit).toHaveAttribute("aria-disabled", false);
    expect(server.writes[0]?.body).toEqual({ ownerId: null, timeZone: "Europe/Paris" });
  }).pipe(Effect.provide([server.layer, TestHost.layer()]));
});
