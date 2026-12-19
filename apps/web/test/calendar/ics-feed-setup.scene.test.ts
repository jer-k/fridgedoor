import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import {
  IcsFeedSetupMessage as Message,
  IcsFeedSetupNoDeps,
  RefreshIcsFeedChoices,
  SubscribeIcsFeed,
} from "../../src/calendar/ics-feed-setup.ts";
import { IcsFeedAliasesReadFailed } from "../../src/queries/list-ics-feed-aliases.ts";

const school = { id: "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a", label: "School timetable" };

const club = { id: "d97a7a50-6f01-41aa-a41e-9808296beb9f", label: "Club calendar" };

const robin = { id: "robin", name: "Robin", colour: "#27634c", version: "1" };

const button = (name: string) => HtmlLocator.role("button", { name });

const open = button("Add ICS subscription");

const submit = button("Subscribe");

const feed = HtmlLocator.role("combobox", { name: "Feed" });

const owner = HtmlLocator.role("combobox", { name: "Owner" });

const zone = HtmlLocator.role("combobox", { name: "Time zone" });

it.effect("offers setup only after a nonempty catalog loads", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IcsFeedSetupNoDeps, {
      defaultTimeZone: "America/Los_Angeles",
    });

    scene.loaded("members", []);
    scene.expect(open).toBeAbsent();
    scene.loadFailed("aliases", new IcsFeedAliasesReadFailed()).expect(open).toBeAbsent();
    scene.loaded("aliases", []).expect(open).toBeAbsent();
    scene.loaded("aliases", [school]).expect(open).toExist();
  }),
);

it.effect("requires explicit feed and owner choices and repeats the same unconfirmed request", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IcsFeedSetupNoDeps, {
      defaultTimeZone: "America/Los_Angeles",
    });

    const command = SubscribeIcsFeed.make({
      aliasId: school.id,
      payload: { ownerId: robin.id, timeZone: "Europe/Paris" },
    });

    scene.loaded("aliases", [school]).loaded("members", [robin]);
    scene.click(open).resolve(HtmlCommand.Focus, { found: true });
    scene.expect(feed).toHaveValue("");
    scene.expect(owner).toHaveValue("");
    scene.expect(zone).toHaveValue("America/Los_Angeles");
    scene.expect(submit).toBeDisabled();

    scene.change(feed, { value: school.id }).expect(submit).toBeDisabled();
    scene.change(owner, { value: "member:robin" }).change(zone, { value: "Europe/Paris" });
    scene.click(submit).expectExact(command);
    scene.expect(HtmlLocator.role("status")).toHaveText("Confirming subscription…");
    scene
      .resolve(SubscribeIcsFeed, Message.FailedSubscribe({ issue: "unconfirmed" }))
      .waitExpired(SubscribeIcsFeed);
    scene.expect(Locator.text("Couldn’t confirm the subscription.")).toExist();
    scene.loaded("aliases", []);
    scene
      .expect(HtmlLocator.role("alert"))
      .toHaveText(
        "Couldn’t confirm the subscription. Check the calendar list before trying again.",
      );
    scene.loaded("aliases", [school]);
    scene.expect(owner).toHaveValue("member:robin");
    scene.expect(zone).toHaveValue("Europe/Paris");
    scene.fire(owner, "change", { value: "none" });
    scene.fire(zone, "change", { value: "UTC" });
    scene
      .click(button("Retry subscription"))
      .expectExact(command)
      .resolve(SubscribeIcsFeed, Message.SucceededSubscribe())
      .waitExpired(SubscribeIcsFeed)
      .resolve(HtmlCommand.Focus, { found: true });
    scene.expect(Locator.text("Subscription added.")).toExist();
  }),
);

it.effect("keeps owner and time zone through conflicts and a disappearing catalog", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IcsFeedSetupNoDeps, { defaultTimeZone: "UTC" });

    scene.loaded("aliases", [school, club]).loaded("members", [robin]);
    scene.click(open).resolve(HtmlCommand.Focus, { found: true });
    scene
      .change(feed, { value: school.id })
      .change(owner, { value: "none" })
      .change(zone, { value: "Europe/Paris" });
    scene
      .click(submit)
      .expectExact(
        SubscribeIcsFeed.make({
          aliasId: school.id,
          payload: { ownerId: null, timeZone: "Europe/Paris" },
        }),
      )
      .resolve(SubscribeIcsFeed, Message.FailedSubscribe({ issue: "conflict" }))
      .waitExpired(SubscribeIcsFeed);
    scene.expect(Locator.text("A calendar already uses this feed.")).toExist();
    scene.expect(submit).toBeDisabled();
    scene.expect(owner).toHaveValue("none");

    scene.loaded("aliases", []);
    scene.expect(feed).toBeAbsent();
    scene.expect(open).toBeAbsent();
    scene.expect(Locator.text("No feeds are available. Your choices are still here.")).toExist();
    scene
      .click(button("Refresh choices"))
      .expectExact(RefreshIcsFeedChoices.make({}))
      .resolve(RefreshIcsFeedChoices, Component.noop);
    scene.loaded("aliases", [club]);
    scene.expect(Locator.text("Unavailable feed")).toExist();
    scene.expect(owner).toHaveValue("none");
    scene.expect(zone).toHaveValue("Europe/Paris");
    scene.expect(submit).toBeDisabled();
    scene
      .change(feed, { value: club.id })
      .click(submit)
      .expectExact(
        SubscribeIcsFeed.make({
          aliasId: club.id,
          payload: { ownerId: null, timeZone: "Europe/Paris" },
        }),
      )
      .resolve(SubscribeIcsFeed, Message.FailedSubscribe({ issue: "unavailable" }))
      .waitExpired(SubscribeIcsFeed);
    scene.expect(Locator.text("The selected feed is no longer available.")).toExist();
  }),
);
