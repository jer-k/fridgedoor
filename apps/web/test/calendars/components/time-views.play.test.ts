import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { GetEventReminderException } from "#reminders/queries/get-event-reminder-exception";
import { SaveException } from "#calendars/components/event-reminder-exception-editor";
import { HouseholdChanges } from "#household-changes/services/household-changes";
// @vitest-environment happy-dom
import { SetPreparationCompletion } from "#calendars/components/preparation-items";
import { CalendarReadFailed } from "#calendars/queries/calendar-read-failed";
import { GetStoredEvent } from "#calendars/queries/get-stored-event";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { GetDeparturePreparation } from "#calendars/queries/get-departure-preparation";
import { ListPreparationChoices } from "#calendars/queries/list-preparation-choices";
import { GetEventTravel } from "#calendars/queries/get-event-travel";
import { PreparationUnavailable } from "@fridgedoor/domain/departure-preparation";
import { expect, it } from "@effect/vitest";
import { Effect, Layer, Stream } from "effect";
import { Component, Router } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { HtmlLocator } from "effect/ui/html/testing";
import { vi } from "vitest";
import {
  ChangeEventPreparation,
  RefreshEventPreparation,
} from "#calendars/components/event-preparation-editor";
import { RefreshEventTravel, SaveEventTravel } from "#calendars/components/event-travel-editor";
import { CalendarTimeViewsNoDeps } from "#calendars/components/time-views";
import { AppRoute } from "#routes";
import { household } from "../../tasks/components/board-fixtures.ts";
import { timed } from "../../today/components/today-fixtures.ts";

const date = "2026-11-01";

const props = {
  date,
  dayCount: 1,
  view: "day",
  route: AppRoute.Calendar({ search: { date, calendarView: "day" } }),
  timeZone: "UTC",
  locale: "en-US",
  members: household,
  calendars: [
    {
      value: { id: "family", name: "Family calendar", colour: "#27634c", timeZone: "UTC" },
      ownerId: "ada",
      source: "local",
      version: "1",
    },
  ],
} as const;

const practice = timed("Practice", `${date}T09:00:00Z`, `${date}T10:00:00Z`);

const overlapping = [
  timed("Breakfast", `${date}T07:00:00Z`, `${date}T08:00:00Z`),
  timed("Pick-up", `${date}T07:15:00Z`, `${date}T08:15:00Z`),
  practice,
  timed("Lesson", `${date}T09:15:00Z`, `${date}T10:15:00Z`),
];

const practiceButton = /, Practice$/u;

const practiceGroup = /^2 events, 9:00\sAM/u;

const Day = CalendarTimeViewsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      Router.memory({ routes: AppRoute, url: AppRoute.print(props.route) }),
      ListTaskOccurrences.toLayer(() => Effect.die("Unexpected chore read")),
      ListEventOccurrences.toLayer(({ members }) =>
        Effect.succeed(members?.[0] === "max" ? [] : overlapping),
      ),
      GetStoredEvent.toLayer(() => Effect.fail(new CalendarReadFailed())),
      GetDeparturePreparation.toLayer(() =>
        Effect.succeed(PreparationUnavailable.make({ reason: "noTravel" })),
      ),
      ListPreparationChoices.toLayer(() => Effect.die("Unexpected preparation choices read")),
      ChangeEventPreparation.toLayer(() => Effect.die("Unexpected preparation change")),
      SetPreparationCompletion.toLayer(() => Effect.die("Unexpected preparation completion")),
      RefreshEventPreparation.layer,
      GetEventTravel.toLayer(() => Effect.fail(new CalendarReadFailed())),
      RefreshEventTravel.layer,
      GetEventReminderException.toLayer(() => Effect.fail(new CalendarReadFailed())),
      SaveException.toLayer(() => Effect.die("Unexpected reminder exception write")),
      Layer.succeed(HouseholdChanges, Stream.empty),
      SaveEventTravel.toLayer(() => Effect.die("Unexpected travel write")),
    ),
  ),
);

const mountDay = Effect.gen(function* () {
  const style = document.createElement("style");
  const container = document.createElement("div");
  style.textContent =
    '[data-part="lane-measure"] { inline-size: 90px; padding-inline-start: 20px; }';
  document.head.append(style);
  document.body.append(container);

  const width = vi.spyOn(window.HTMLElement.prototype, "clientWidth", "get").mockReturnValue(240);
  const rect = new window.DOMRect(0, 0, 100, 60);

  const bounds = vi
    .spyOn(window.HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue(rect);

  const layout = vi
    .spyOn(window.HTMLElement.prototype, "getClientRects")
    .mockReturnValue(
      Object.assign([rect], { item: (index: number) => (index === 0 ? rect : null) }),
    );

  const measurements = new Set<() => void>();

  class MeasuredResizeObserver extends window.ResizeObserver {
    readonly report: () => void;

    constructor(callback: ResizeObserverCallback) {
      super(callback);
      this.report = () => callback([], this);
    }

    override observe(node?: Element) {
      if (node?.matches(`[data-part="day-column"][data-calendar-day="${date}"]`))
        measurements.add(this.report);
    }

    override disconnect() {
      measurements.delete(this.report);
    }
  }

  vi.stubGlobal("ResizeObserver", MeasuredResizeObserver);
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      bounds.mockRestore();
      layout.mockRestore();
      width.mockRestore();
      vi.unstubAllGlobals();
      style.remove();
      container.remove();
    }),
  );

  const root = yield* BrowserHost.mountEffect(Day, props, container, { head: false });

  yield* Effect.promise(() => expect.poll(() => measurements.size).toBe(1));

  const button = (name: string | RegExp, hidden = false) =>
    HtmlLocator.getByRole(container, "button", { name, hidden });

  const hasButton = (name: string | RegExp, hidden = false) =>
    Effect.promise(() =>
      expect
        .poll(() => HtmlLocator.queryAllByRole(container, "button", { name, hidden }))
        .toHaveLength(1),
    );

  const resize = (pixels: number) => {
    width.mockReturnValue(pixels);
    measurements.forEach((measure) => measure());
  };

  const hideEvents = () =>
    root.setProps({
      ...props,
      route: AppRoute.Calendar({ search: { ...props.route.search, member: "max" } }),
    });

  return { document, root, button, hasButton, resize, hideEvents };
});

it.effect("returns event details focus to the opener, its new group, or the day header", () =>
  Effect.gen(function* () {
    const { document, button, hasButton, resize, hideEvents } = yield* mountDay;

    const open = Effect.gen(function* () {
      yield* hasButton(practiceButton);
      const opener = button(practiceButton);
      opener.focus();
      opener.click();
      yield* Effect.promise(() =>
        expect
          .poll(() => HtmlLocator.queryAllByRole(document, "dialog", { name: "Practice" }))
          .toHaveLength(1),
      );
      const dialog = HtmlLocator.getByRole(document, "dialog", { name: "Practice" });
      const title = HtmlLocator.getByRole(dialog, "heading", { name: "Practice" });
      yield* Effect.promise(() => expect.poll(() => document.activeElement === title).toBe(true));

      return { opener, close: HtmlLocator.getByRole(dialog, "button", { name: "Close" }) };
    });

    const ordinary = yield* open;
    ordinary.close.click();
    yield* Effect.promise(() =>
      expect.poll(() => document.activeElement === ordinary.opener).toBe(true),
    );

    const regrouped = yield* open;
    resize(110);
    yield* hasButton(practiceGroup, true);
    expect(regrouped.opener.isConnected).toBe(false);
    const group = button(practiceGroup, true);
    regrouped.close.click();
    yield* Effect.promise(() => expect.poll(() => document.activeElement === group).toBe(true));

    resize(240);
    yield* open;
    hideEvents();
    yield* Effect.promise(() =>
      expect
        .poll(() => document.activeElement?.getAttribute("aria-label"))
        .toBe("Sunday, November 1, 2026"),
    );
  }),
);

it.effect.each([
  ["en-US", "9:00\u00a0AM – 10:00\u00a0AM", "Ada", "\u200E"],
  ["de-DE", "09:00 – 10:00", "Ada", "\u200E"],
  ["en-US", "9:00\u00a0AM – 10:00\u00a0AM", "דנה", "\u200F"],
])(
  "writes a day list time as %s writes it, reading in the owner's direction",
  ([locale = "en-US", timing = "", owner = "", direction = ""]) =>
    Effect.gen(function* () {
      const { document, root, hasButton } = yield* mountDay;

      const members = household.map((member) =>
        member.id === "ada" ? { ...member, name: owner } : member,
      );

      root.setProps({ ...props, locale, members });
      yield* hasButton(practiceButton);

      const day = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }).format(
        Date.parse(`${date}T00:00:00Z`),
      );

      yield* Effect.promise(() =>
        expect
          .poll(() => HtmlLocator.queryAllByRole(document, "button", { name: day }))
          .not.toHaveLength(0),
      );
      HtmlLocator.queryAllByRole(document, "button", { name: day })[0]?.click();
      yield* Effect.promise(() =>
        expect
          .poll(() =>
            HtmlLocator.queryAllByRole(document, "button", { name: "Practice" }).map((row) =>
              row.getAttribute("aria-description"),
            ),
          )
          .toEqual([`${direction}\u2066${timing}\u2069 · \u2068${owner}\u2069`]),
      );
    }),
);

it.effect("moves focus from a resize handle to its group when overlap changes", () =>
  Effect.gen(function* () {
    const { document, button, hasButton, resize } = yield* mountDay;
    yield* hasButton("Resize Practice");
    const handle = button("Resize Practice");
    expect(button(practiceButton).tabIndex).toBe(-1);
    handle.focus();
    expect(document.activeElement === handle).toBe(true);

    resize(110);
    yield* hasButton(practiceGroup);
    const group = button(practiceGroup);
    yield* Effect.promise(() => expect.poll(() => document.activeElement === group).toBe(true));
    expect(group.tabIndex).toBe(0);
  }),
);
