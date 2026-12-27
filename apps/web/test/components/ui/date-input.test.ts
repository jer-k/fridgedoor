// @vitest-environment happy-dom
import { assert, describe, expect, it } from "@effect/vitest";
import { Effect, Scheduler } from "effect";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { checkDate } from "../../../src/components/ui/date-input.ts";
import { dateInputExamples, DateInputExample } from "./date-input.cases.ts";

const settle = Effect.promise(async () => {
  for (let turn = 0; turn < 4; turn++) {
    await setImmediate();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
});

const mount = Effect.fnUntraced(function* (
  props: (typeof dateInputExamples)[keyof typeof dateInputExamples]["props"],
) {
  const container = document.createElement("div");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  yield* BrowserHost.mountEffect(DateInputExample, props, container, { head: false }).pipe(
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
  );
  yield* settle;

  const find = <E extends Element>(selector: string) => {
    const found = container.querySelector<E>(selector);
    assert.isNotNull(found, selector);

    return found;
  };

  const input = find<HTMLInputElement>("input[type='text']");
  const trigger = find<HTMLButtonElement>("button[aria-haspopup='dialog']");

  const click = (element: HTMLElement) =>
    Effect.gen(function* () {
      element.focus();
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      yield* settle;
    });

  const popup = () => container.querySelector<HTMLElement>("[role='dialog']");

  const day = (name: string) => find<HTMLButtonElement>(`button[aria-label*='${name}']`);

  const month = () => container.querySelector("table")?.getAttribute("aria-labelledby");

  const title = () => container.querySelector(`[id='${month()}']`)?.textContent;

  const type = (text: string) =>
    Effect.gen(function* () {
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      yield* settle;
    });

  const blur = Effect.gen(function* () {
    input.blur();
    yield* settle;
  });

  const key = (key: string) =>
    Effect.gen(function* () {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      yield* settle;
    });

  const named = (name: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === name,
    ) ?? find<HTMLButtonElement>(`button[aria-label='${name}']`);

  return {
    container,
    input,
    trigger,
    click,
    popup,
    day,
    title,
    type,
    blur,
    key,
    named,
    sent: () => container.querySelector("[role='log']")?.textContent,
    saved: () => container.querySelector("[role='status']")?.textContent,
  };
});

describe("DateInput behavior", () => {
  it.live("is named by the Field's label, which focuses the box", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.filled.props);
      const id = box.input.getAttribute("aria-labelledby");
      const label = box.container.querySelector<HTMLElement>(`[id='${id}']`);
      assert.isNotNull(label);

      expect(label.textContent).toBe("Party date");
      label.click();
      yield* settle;
      expect(document.activeElement).toBe(box.input);
    }),
  );

  it.live("opens a named popup on the value's month, focused on its day", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.filled.props);

      expect(box.popup()).toBeNull();
      yield* box.click(box.trigger);
      expect(box.popup()?.getAttribute("aria-label")).toBe("Party date");
      expect(box.title()).toBe("December 2026");
      expect(box.day("December 22, 2026").hasAttribute("autofocus")).toBe(true);
    }),
  );

  it.live("sends a picked day once, closes and returns focus to the button", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.filled.props);

      yield* box.click(box.trigger);
      yield* box.click(box.day("December 24, 2026"));
      expect(box.sent()).toBe('["2026-12-24"]');
      expect(box.input.value).toBe("12/24/2026");
      expect(box.trigger.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(box.trigger);
    }),
  );

  it.live("changes month across a year and sends nothing", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.filled.props);

      yield* box.click(box.trigger);
      yield* box.click(box.named("Next month"));
      expect(box.title()).toBe("January 2027");
      yield* box.click(box.named("Previous month"));
      yield* box.click(box.named("Previous month"));
      expect(box.title()).toBe("November 2026");
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("has the 29th of February in a leap year", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.leapDay.props);

      expect(box.input.value).toBe("02/29/2028");
      yield* box.click(box.trigger);
      expect(box.title()).toBe("February 2028");
      yield* box.click(box.trigger);
      yield* box.type("02/29/2027");
      yield* box.blur;
      expect(box.input.value).toBe("02/29/2027");
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("commits typing on Enter and on leaving, and clearing sends null", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.filled.props);

      yield* box.type("1/5/2027");
      expect(box.sent()).toBe("[]");
      yield* box.key("Enter");
      expect(box.sent()).toBe('["2027-01-05"]');
      yield* box.type("1986-03-04");
      yield* box.blur;
      yield* box.type("");
      yield* box.blur;
      expect(box.sent()).toBe('["2027-01-05","1986-03-04",null]');
    }),
  );

  it.live("keeps unresolved text until a day is picked, even the original day", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.filled.props);

      yield* box.type("next Friday");
      yield* box.key("Enter");
      expect(box.input.value).toBe("next Friday");
      yield* box.blur;
      expect(box.input.value).toBe("next Friday");
      yield* box.click(box.trigger);
      yield* box.click(box.day("December 22, 2026"));
      expect(box.input.value).toBe("12/22/2026");
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("refuses typed and picked days outside the limits", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.limits.props);

      yield* box.type("12/09/2026");
      yield* box.blur;
      yield* box.type("01/16/2027");
      yield* box.blur;
      expect(box.input.value).toBe("01/16/2027");
      yield* box.click(box.trigger);
      expect(box.day("December 9, 2026").disabled).toBe(true);
      expect(box.day("December 10, 2026").disabled).toBe(false);
      expect(box.named("Previous month").disabled).toBe(true);
      expect(box.sent()).toBe("[]");
      yield* box.click(box.trigger);
      yield* box.type("01/15/2027");
      yield* box.blur;
      expect(box.sent()).toBe('["2027-01-15"]');
    }),
  );

  it.live("keeps typed text when the value changes elsewhere", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.form.props);

      yield* box.type("01/02/2027");
      box.named("Change elsewhere").click();
      yield* settle;
      expect(box.input.value).toBe("01/02/2027");
      yield* box.blur;
      expect(box.sent()).toBe('["2027-01-02"]');
    }),
  );

  it.live("loses nothing typed when the form is saved at once", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.form.props);

      yield* box.type("03/04/2027");
      box.input.blur();
      box.container.querySelector("form")?.requestSubmit();
      yield* settle;
      expect(box.saved()).toBe("Saved 2027-03-04");
    }),
  );

  it.live("opens on today for an unreadable value and sends nothing", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.unreadable.props);

      yield* box.click(box.trigger);
      expect(box.title()).toBe("December 2026");
      yield* box.type("");
      yield* box.blur;
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("does not open while disabled", () =>
    Effect.gen(function* () {
      const box = yield* mount(dateInputExamples.disabled.props);

      yield* box.click(box.trigger);
      expect(box.popup()).toBeNull();
    }),
  );
});

describe("date drafts", () => {
  it("accepts local digits and ISO, keeps year zero and rejects impossible dates", () => {
    for (const [locale, text, expected] of [
      ["en-US", "3/4/2028", "2028-03-04"],
      ["en-GB", "3/4/2028", "2028-04-03"],
      ["en-GB", "2028-03-04", "2028-03-04"],
      ["de-DE", "29.02.2028", "2028-02-29"],
      ["ar-EG", "٢٩/٠٢/٢٠٢٨", "2028-02-29"],
      ["en-US", "03/08/0000", "0000-03-08"],
      ["en-US", "02/29/2027", undefined],
      ["en-US", "02/30/2028", undefined],
      ["en-US", "13/01/2027", undefined],
      ["en-US", "  ", undefined],
      ["en-US", "", null],
    ] as const) {
      const result = checkDate({ locale, value: "2027-01-01", draft: { text, attempted: false } });
      expect(result.value).toBe(expected);
      expect(result.text).toBe(text);
      expect(result.error).toBeUndefined();
    }
  });
  it("describes the range in the same date order after attempting a required clear", () => {
    const result = checkDate({
      locale: "en-GB",
      value: "2027-03-30",
      min: "2027-03-27",
      max: "2027-03-31",
      required: true,
      draft: { text: "", attempted: true },
    });

    expect(result.value).toBeUndefined();
    expect(result.error).toBe("Enter a valid date between 27/03/2027 and 31/03/2027 (DD/MM/YYYY).");
  });
});

it("round-trips localized drafts without interpreting year-day-month as ISO", () => {
  for (const locale of [
    "mk",
    "yo",
    "kkj",
    "bg-BG",
    "ky-KG",
    "ar-EG",
    "fa-IR",
    "ko-KR",
    "en-US",
    "bn-BD",
    "hu-HU",
  ]) {
    for (const value of ["2027-03-05", "2028-02-29", "0000-02-29", "0001-01-01", "9999-12-31"]) {
      const shown = checkDate({ locale, value, draft: { text: null, attempted: false } });

      const typed = checkDate({
        locale,
        value: null,
        draft: { text: shown.text, attempted: true },
      });

      expect(typed.value, locale).toBe(value);
    }

    const value = "2027-03-05";

    const read = (text: string | null) =>
      checkDate({ locale, value, draft: { text, attempted: true } });

    const shown = read(null);
    expect(read(shown.text).value, locale).toBe(value);
    expect(read("2027-05-03").value, locale).toBe("2027-05-03");
    expect(read("2027-13-02").value, locale).toBeUndefined();
    expect(read("2027-02-29").value, locale).toBeUndefined();

    if (locale === "ky-KG") {
      expect(shown.text).toBe("2027/05/03");
      expect(read("2027-31-03").error).toContain("YYYY/DD/MM");
    }

    if (locale === "bg-BG") expect(read("05.03.2027 г.").value).toBe(value);

    if (locale === "ar-EG") expect(read("٢٠٢٧-٠٣-٠٥").value).toBe(value);
  }
});
