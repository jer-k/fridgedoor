import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AgendaEvents } from "../../src/components/agenda.ts";
import { AppAgendaCases, agendaProps } from "./agenda.cases.ts";

const sunday = HtmlLocator.role("button", { name: "Sunday, October 18, 2026, Today" });

const monday = HtmlLocator.role("button", { name: "Monday, October 19, 2026" });

const pottery = HtmlLocator.role("button", {
  name: "9:30 AM – 11:00 AM, Pottery workshop, Community arts center, Avery Lane, Now",
});

const trainOnMonday = HtmlLocator.role("button", { name: /^Continues.*Overnight train/u });

it.layer(TestHost.layer())("App Agenda", (it) => {
  it.effect("announces time, location, ownership, continuation, and the display date", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(AppAgendaCases["two-days"]);

      yield* play.expect(sunday).toHaveAttributes({ "aria-current": "date", tabindex: "0" });
      yield* play.expect(monday).toHaveAttributes({ "aria-current": false, tabindex: "-1" });
      yield* play.expect(pottery).toHaveAttributes({
        "data-now": "",
        style: /--fd-calendar-event-color:#5e8061/u,
      });
      yield* play
        .expect(Locator.and(Locator.tag("bdi"), Locator.text("9:30 AM", { exact: true })))
        .toHaveCount(1);
      yield* play
        .expect(Locator.and(Locator.tag("bdi"), Locator.text("11:00 AM", { exact: true })))
        .toHaveAttribute("class", /fd-agenda-time-secondary/u);
      yield* play.expect(Locator.text("Avery Lane", { exact: true })).toHaveCount(3);
      yield* play.expect(Locator.text("Community arts center", { exact: true })).toHaveCount(1);
      yield* play
        .expect(
          Locator.inside(
            pottery,
            Locator.and(Locator.attr("aria-hidden", "true"), Locator.text("·", { exact: true })),
          ),
        )
        .toHaveCount(1);
      yield* play
        .expect(HtmlLocator.role("button", { name: "All day, Library book sale, Library" }))
        .toHaveAttribute("data-all-day", "");
      yield* play
        .expect(
          HtmlLocator.role("button", { name: "All day · Continues, Family visiting, Family" }),
        )
        .toHaveCount(2);
      yield* play
        .expect(trainOnMonday)
        .toHaveAttributes({ "data-continues-before": "", "data-now": false });
      yield* play
        .expect(
          HtmlLocator.role("button", { name: "10:00 AM – 11:15 AM, Walk along the waterfront" }),
        )
        .toHaveCount(1);
    }),
  );

  it.effect("uses roving focus and forwards the exact displayed date for a split occurrence", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(AppAgendaCases["two-days"]);
      const train = agendaProps.occurrences.find(({ uid }) => uid === "train");

      assert.isDefined(train);
      yield* play.focus(sunday);
      yield* play.keydown(sunday, "ArrowRight");
      yield* play.expect(monday).toBeFocused();
      yield* play.click(monday);
      yield* play.expect(monday).toHaveAttribute("aria-pressed", "true");
      yield* play.click(trainOnMonday);
      yield* play.expect(monday).toHaveAttribute("aria-pressed", "false");
      yield* play.expect(trainOnMonday).toHaveAttributes({ "aria-pressed": "true", tabindex: "0" });
      yield* play
        .expect(HtmlLocator.role("button", { name: /^10:30 PM.*Overnight train/u }))
        .toHaveAttributes({ "aria-pressed": "false", tabindex: "-1" });
      assert.deepStrictEqual(play.root.emitted, [
        AgendaEvents.PressedDay({ day: "2026-10-19" }),
        AgendaEvents.PressedOccurrence({
          day: "2026-10-19",
          calendarId: "avery",
          occurrenceId: train.id,
        }),
      ]);
    }),
  );

  it.effect("accepts consumer markup for the owner and retains the accessible row name", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(AppAgendaCases["custom-owner"]);

      yield* play.expect(pottery).toHaveCount(1);
      yield* play.expect(Locator.tag("h3")).toHaveCount(1);
      yield* play.expect(Locator.tag("strong")).toHaveCount(2);
    }),
  );

  it.effect("renders an empty region with no focus targets", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(AppAgendaCases.empty);

      yield* play
        .expect(HtmlLocator.role("region", { name: "Agenda" }))
        .toHaveText("No events scheduled.");
      yield* play.expect(HtmlLocator.role("button")).toHaveCount(0);
    }),
  );
});
