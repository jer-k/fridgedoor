import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { CalendarDetailsCases } from "./calendar-details.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const dialog = (name: string) => HtmlLocator.role("dialog", { name });

it.layer(TestHost.layer())("Calendar Details", (it) => {
  it.effect("opens on the event title and offers editing only when the caller supplies it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CalendarDetailsCases.gallery);
      const trigger = button("Pottery workshop");
      const details = dialog("Pottery workshop");
      const title = HtmlLocator.role("heading", { name: "Pottery workshop" });

      yield* play
        .expect(trigger)
        .toHaveAttributes({ "aria-haspopup": "dialog", "aria-expanded": "false" });
      yield* play.click(trigger);
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "true");
      yield* play.expect(title).toHaveAttributes({ tabindex: "-1", autofocus: "" });
      yield* play
        .expect(Locator.inside(details, Locator.text("Community arts center", { exact: true })))
        .toExist();
      yield* play
        .expect(Locator.inside(details, Locator.attr("datetime", "2026-10-18T16:30:00Z")))
        .toHaveText(/9:30\sAM/u);
      yield* play.expect(button("Edit event")).toBeAbsent();
      yield* play.click(button("Close"));
      yield* play.expect(details).toBeAbsent();
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
      yield* play.click(button("Editable workshop"));
      yield* play.click(button("Edit event"));
      yield* play.expect(details).toBeAbsent();
      yield* play
        .expect(HtmlLocator.role("status"))
        .toHaveText("Requested an edit for “Pottery workshop”.");
    }),
  );

  it.effect("opens an all-day event from the day list and moves focus to Close", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CalendarDetailsCases.populated);
      const trigger = button("Sunday schedule");
      const schedule = dialog("Schedule for Sunday, October 18, 2026");
      const event = dialog("Library book sale");
      const close = button("Close");

      yield* play.click(trigger);
      yield* play
        .expect(Locator.inside(schedule, Locator.text("2 scheduled · 1 all day")))
        .toExist();
      yield* play.click(Locator.inside(schedule, button("Library book sale")));
      yield* play.expect(schedule).toBeAbsent();
      yield* play.expect(Locator.inside(event, Locator.text("All day", { exact: true }))).toExist();
      yield* play
        .expect(Locator.inside(event, Locator.text("Owner unknown", { exact: true })))
        .toExist();
      yield* play.expect(close).toBeFocused();
      yield* play.click(close);
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
    }),
  );

  it.effect("shows the empty schedule without inactive rows", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CalendarDetailsCases.empty);
      const schedule = dialog("Schedule for Wednesday, October 21, 2026");

      yield* play.click(button("Wednesday schedule"));
      yield* play
        .expect(Locator.inside(schedule, Locator.text("0 scheduled · 0 all day")))
        .toExist();
      yield* play.expect(Locator.inside(schedule, HtmlLocator.role("button"))).toHaveText("Close");
    }),
  );

  it.effect("keeps, discards, and saves a real travel-time draft", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CalendarDetailsCases.travel);
      const trigger = button("Pottery workshop travel time");
      const minutes = HtmlLocator.label("Travel minutes");
      const close = button("Close");
      const question = HtmlLocator.role("alertdialog", { name: "Discard your changes?" });

      yield* play.click(trigger);
      yield* play.expect(minutes).toHaveValue("20");
      yield* play.type(minutes, "35");
      yield* play.click(close);
      yield* play.expect(question).toExist();
      yield* play.click(button("Keep editing"));
      yield* play.expect(question).toBeAbsent();
      yield* play.expect(minutes).toHaveValue("35");
      yield* play.click(close);
      yield* play.click(button("Discard"));
      yield* play.expect(dialog("Pottery workshop")).toBeAbsent();

      yield* play.click(trigger);
      yield* play.expect(minutes).toHaveValue("20");
      yield* play.type(minutes, "30");
      yield* play.click(button("Save travel time"));
      yield* play.expect(Locator.text("Travel time saved.")).toExist();
      yield* play.click(close);
      yield* play.expect(dialog("Pottery workshop")).toBeAbsent();
      yield* play.click(trigger);
      yield* play.expect(minutes).toHaveValue("30");
    }),
  );
});
