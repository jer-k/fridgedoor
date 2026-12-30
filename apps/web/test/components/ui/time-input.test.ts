// @vitest-environment happy-dom
import { assert, describe, expect, it } from "@effect/vitest";
import { Effect, Scheduler } from "effect";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { timeInputExamples, TimeInputExample } from "./time-input.cases.ts";

const settle = Effect.promise(async () => {
  for (let turn = 0; turn < 4; turn++) {
    await setImmediate();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
});

const mount = Effect.fnUntraced(function* (
  props: (typeof timeInputExamples)[keyof typeof timeInputExamples]["props"],
) {
  const container = document.createElement("div");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  yield* BrowserHost.mountEffect(TimeInputExample, props, container, { head: false }).pipe(
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
  );
  yield* settle;

  const find = <E extends Element>(selector: string) => {
    const found = container.querySelector<E>(selector);
    assert.isNotNull(found, selector);

    return found;
  };

  const trigger = find<HTMLButtonElement>("button[aria-haspopup='dialog']");

  const click = (element: HTMLElement) =>
    Effect.gen(function* () {
      element.focus();
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      yield* settle;
    });

  const popup = () => container.querySelector<HTMLElement>("[role='dialog']");

  const column = (name: string) => find<HTMLElement>(`[role='radiogroup'][aria-label='${name}']`);

  const radios = (name: string) =>
    Array.from(column(name).querySelectorAll<HTMLButtonElement>("[role='radio']"));

  const radio = (name: string, label: string) => {
    const found = radios(name).find((item) => item.textContent === label);
    assert.isDefined(found, `${name} ${label}`);

    return found;
  };

  const picked = (name: string) =>
    radios(name).find((item) => item.getAttribute("aria-checked") === "true")?.textContent;

  const pick = (name: string, label: string) => click(radio(name, label));

  const press = (element: HTMLElement, key: string) =>
    Effect.gen(function* () {
      element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      yield* settle;
    });

  const named = (name: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === name,
    ) ?? find<HTMLButtonElement>(`button[aria-label='${name}']`);

  return {
    container,
    trigger,
    click,
    popup,
    column,
    radios,
    radio,
    picked,
    pick,
    press,
    named,
    offers: (name: string) =>
      Array.from(container.querySelectorAll("button")).some(
        (button) => button.textContent === name,
      ),
    shown: () => trigger.firstElementChild?.textContent?.replace(/\s/g, " "),
    sent: () => container.querySelector("[role='log']")?.textContent,
    saved: () => container.querySelector("[role='status']")?.textContent,
  };
});

describe("TimeInput behavior", () => {
  it.live("is named by the label and the time, and the label focuses it without opening", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);
      const ids = box.trigger.getAttribute("aria-labelledby")?.split(" ") ?? [];

      const words = ids.map(
        (id) => box.container.querySelector<HTMLElement>(`[id='${id}']`)?.textContent,
      );

      expect(words.map((word) => word?.replace(/\s/g, " "))).toEqual(["Dinner time", "6:30 PM"]);
      box.container.querySelector<HTMLElement>(`[id='${ids[0]}']`)?.click();
      yield* settle;
      expect(document.activeElement).toBe(box.trigger);
      expect(box.popup()).toBeNull();
    }),
  );

  for (const opener of ["ArrowDown", "ArrowUp"]) {
    it.live(`opens on ${opener}`, () =>
      Effect.gen(function* () {
        const box = yield* mount(timeInputExamples.filled.props);

        box.trigger.focus();
        yield* box.press(box.trigger, opener);
        expect(box.popup()).not.toBeNull();
        expect(box.sent()).toBe("[]");
      }),
    );
  }

  it.live("opens a named popup of three named columns, focused on the hour", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);

      expect(box.popup()).toBeNull();
      yield* box.click(box.trigger);
      expect(box.popup()?.getAttribute("aria-label")).toBe("Dinner time");
      expect(box.radios("Hour")).toHaveLength(12);
      expect(box.radios("Minute")).toHaveLength(12);
      expect(box.radios("AM or PM").map((item) => item.textContent)).toEqual(["AM", "PM"]);
      expect([box.picked("Hour"), box.picked("Minute"), box.picked("AM or PM")]).toEqual([
        "6",
        "30",
        "PM",
      ]);
      expect(box.radio("Hour", "6").hasAttribute("autofocus")).toBe(true);

      for (const name of ["Hour", "Minute", "AM or PM"]) {
        expect(box.radios(name).filter((item) => item.tabIndex === 0)).toHaveLength(1);
      }
    }),
  );

  it.live("sends each pick at once and stays open, then Done returns focus", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);

      yield* box.click(box.trigger);
      yield* box.pick("Hour", "7");
      yield* box.pick("Minute", "05");
      yield* box.pick("AM or PM", "AM");
      yield* box.pick("AM or PM", "AM");
      expect(box.sent()).toBe('["19:30","19:05","07:05"]');
      expect(box.shown()).toBe("7:05 AM");
      expect(box.popup()).not.toBeNull();
      yield* box.click(box.named("Done"));
      expect(box.popup()).toBeNull();
      expect(document.activeElement).toBe(box.trigger);
    }),
  );

  it.live("picks with the arrow keys inside a column", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);

      yield* box.click(box.trigger);
      yield* box.press(box.radio("Minute", "30"), "ArrowDown");
      expect(document.activeElement).toBe(box.radio("Minute", "35"));
      expect(box.sent()).toBe('["18:35"]');
    }),
  );

  it.live("fills in the morning from an hour in an empty box", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.empty.props);

      yield* box.click(box.trigger);
      expect([box.picked("Hour"), box.picked("Minute"), box.picked("AM or PM")]).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
      yield* box.pick("Hour", "9");
      expect(box.sent()).toBe('["09:00"]');
      expect([box.picked("Minute"), box.picked("AM or PM")]).toEqual(["00", "AM"]);
    }),
  );

  it.live("keeps PM and a minute picked before the hour", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.empty.props);

      yield* box.click(box.trigger);
      yield* box.pick("AM or PM", "PM");
      yield* box.pick("Minute", "15");
      expect(box.sent()).toBe("[]");
      yield* box.pick("Hour", "12");
      expect(box.sent()).toBe('["12:15"]');
    }),
  );

  it.live("reads midnight and noon on a 12-hour clock", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.midnight.props);

      yield* box.click(box.trigger);
      expect([box.picked("Hour"), box.picked("AM or PM")]).toEqual(["12", "AM"]);
      yield* box.pick("AM or PM", "PM");
      yield* box.pick("AM or PM", "AM");
      expect(box.sent()).toBe('["12:00","00:00"]');
    }),
  );

  it.live("uses 24 hours with no AM or PM where the locale does", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.britishEmpty.props);

      yield* box.click(box.trigger);
      expect(box.radios("Hour")).toHaveLength(24);
      expect(box.popup()?.querySelectorAll("[role='radiogroup']")).toHaveLength(2);
      yield* box.pick("Hour", "0");
      yield* box.pick("Hour", "12");
      yield* box.pick("Hour", "23");
      expect(box.sent()).toBe('["00:00","12:00","23:00"]');
      expect(box.shown()).toBe("23:00");
    }),
  );

  it.live("adds a picked row for a minute between the steps", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.oddMinute.props);

      yield* box.click(box.trigger);
      expect(box.picked("Minute")).toBe("42");
      expect(box.radios("Minute").map((item) => item.textContent)).toContain("42");
      yield* box.pick("Minute", "45");
      expect(box.radios("Minute").map((item) => item.textContent)).toContain("42");
      yield* box.pick("Minute", "42");
      expect(box.sent()).toBe('["07:45","07:42"]');
      yield* box.pick("Minute", "40");
      yield* box.click(box.named("Done"));
      yield* box.click(box.trigger);
      expect(box.radios("Minute")).toHaveLength(12);
    }),
  );

  it.live("sends nothing for looking, Done, Escape or the time already shown", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.seconds.props);

      yield* box.click(box.trigger);
      yield* box.click(box.named("Done"));
      yield* box.click(box.trigger);
      yield* box.press(box.radio("Hour", "9"), "Escape");
      expect(box.popup()).toBeNull();
      yield* box.click(box.trigger);
      yield* box.pick("Hour", "9");
      yield* box.pick("Minute", "30");
      yield* box.pick("AM or PM", "AM");
      expect(box.sent()).toBe("[]");
      expect(box.shown()).toBe("9:30 AM");
      yield* box.pick("Minute", "35");
      expect(box.sent()).toBe('["09:35"]');
    }),
  );

  it.live("keeps a minute and PM picked in an empty box through Done", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.empty.props);

      yield* box.click(box.trigger);
      yield* box.pick("Minute", "15");
      yield* box.pick("AM or PM", "PM");
      yield* box.click(box.named("Done"));
      expect(box.sent()).toBe("[]");
      expect(box.shown()).toBe("Choose time");
      yield* box.click(box.trigger);
      expect([box.picked("Minute"), box.picked("AM or PM")]).toEqual(["15", "PM"]);
      yield* box.pick("Hour", "8");
      expect(box.sent()).toBe('["20:15"]');
    }),
  );

  it.live("clears to null, closes, returns focus and forgets the picks", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);

      yield* box.click(box.trigger);
      yield* box.click(box.named("Clear"));
      expect(box.sent()).toBe("[null]");
      expect(box.popup()).toBeNull();
      expect(document.activeElement).toBe(box.trigger);
      expect(box.shown()).toBe("Choose time");
      yield* box.click(box.trigger);
      expect(box.offers("Clear")).toBe(false);
      expect([box.picked("Hour"), box.picked("Minute"), box.picked("AM or PM")]).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    }),
  );

  for (const key of ["required", "empty", "unreadable"] as const) {
    it.live(`offers no Clear in the ${key} box`, () =>
      Effect.gen(function* () {
        const box = yield* mount(timeInputExamples[key].props);

        yield* box.click(box.trigger);
        expect(box.offers("Done")).toBe(true);
        expect(box.offers("Clear")).toBe(false);
      }),
    );
  }

  it.live("shows an unreadable value as empty and sends nothing", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.unreadable.props);

      expect(box.shown()).toBe("Choose time");
      yield* box.click(box.trigger);
      expect(box.picked("Hour")).toBeUndefined();
      yield* box.click(box.named("Done"));
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("shows a time changed elsewhere, on the box and in the columns", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.form.props);

      box.named("Change elsewhere").click();
      yield* settle;
      expect(box.shown()).toBe("8:15 PM");
      yield* box.click(box.trigger);
      expect(box.radio("Hour", "8").hasAttribute("autofocus")).toBe(true);
      expect([box.picked("Minute"), box.picked("AM or PM")]).toEqual(["15", "PM"]);
    }),
  );

  it.live("keeps the end of a time range empty after Clear", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.pair.props);
      const end = box.named("12:00 PM");

      yield* box.click(end);
      yield* box.click(box.named("Clear"));
      expect(end.firstElementChild?.textContent).toBe("Choose time");
      expect(box.shown()).toBe("10:00 AM");
    }),
  );

  it.live("gives a required box a hidden form value and no aria-required", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.requiredForm.props);
      const input = box.container.querySelector<HTMLInputElement>("input[required]");

      expect(box.trigger.hasAttribute("aria-required")).toBe(false);
      expect([input?.value, input?.getAttribute("aria-hidden"), input?.tabIndex]).toEqual([
        "",
        "true",
        -1,
      ]);
      yield* box.click(box.trigger);
      yield* box.pick("Hour", "5");
      expect(input?.value).toBe("05:00");
    }),
  );

  it.live("does not open while disabled", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.disabled.props);

      yield* box.click(box.trigger);
      yield* box.press(box.trigger, "ArrowDown");
      expect(box.popup()).toBeNull();
    }),
  );
});
