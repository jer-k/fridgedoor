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

  const input = find<HTMLInputElement>("input[type='text']");
  const trigger = find<HTMLButtonElement>("button[aria-haspopup='dialog']");

  const click = (element: HTMLElement) =>
    Effect.gen(function* () {
      element.focus();
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      yield* settle;
    });

  const popup = () => container.querySelector<HTMLElement>("[role='dialog']");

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
    input,
    trigger,
    click,
    popup,
    column,
    radios,
    radio,
    picked,
    pick,
    press,
    type,
    blur,
    key,
    named,
    shown: () => input.value.replace(/\s/g, " "),
    sent: () => container.querySelector("[role='log']")?.textContent,
    saved: () => container.querySelector("[role='status']")?.textContent,
  };
});

describe("TimeInput behavior", () => {
  it.live("is named by the Field's label, which focuses the box", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);
      const id = box.input.getAttribute("aria-labelledby");
      const label = box.container.querySelector<HTMLElement>(`[id='${id}']`);
      assert.isNotNull(label);

      expect(label.textContent).toBe("Dinner time");
      label.click();
      yield* settle;
      expect(document.activeElement).toBe(box.input);
    }),
  );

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
      yield* box.click(box.named("Done"));
      yield* box.type("12:00 pm");
      yield* box.blur;
      yield* box.type("12:00 am");
      yield* box.blur;
      expect(box.sent()).toBe('["12:00","00:00","12:00","00:00"]');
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

  it.live("opens on a time typed while it was closed", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);

      yield* box.click(box.trigger);
      yield* box.click(box.named("Done"));
      yield* box.type("9:42 am");
      yield* box.key("Enter");
      yield* box.click(box.trigger);
      expect(box.radio("Hour", "9").hasAttribute("autofocus")).toBe(true);
      expect([box.picked("Minute"), box.picked("AM or PM")]).toEqual(["42", "AM"]);
      expect(box.radio("Hour", "9").tabIndex).toBe(0);
    }),
  );

  it.live("keeps seconds until the time is edited", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.seconds.props);

      yield* box.click(box.trigger);
      yield* box.pick("Hour", "9");
      yield* box.pick("Minute", "30");
      yield* box.click(box.trigger);
      box.input.focus();
      yield* box.blur;
      expect(box.sent()).toBe("[]");
      yield* box.click(box.trigger);
      yield* box.pick("Minute", "35");
      expect(box.sent()).toBe('["09:35"]');
    }),
  );

  it.live("commits typing on Enter and on leaving, and clearing sends null", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);

      yield* box.type("9:05 pm");
      expect(box.sent()).toBe("[]");
      yield* box.key("Enter");
      expect(box.sent()).toBe('["21:05"]');
      yield* box.type("7:15");
      yield* box.blur;
      yield* box.type("");
      yield* box.blur;
      expect(box.sent()).toBe('["21:05","07:15",null]');
    }),
  );

  it.live("reads these shortcuts and no others", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.empty.props);
      const read: Record<string, string> = {};

      for (const text of [
        "9:30pm",
        "9:30 PM",
        "21:30",
        "9:30",
        "930",
        "9pm",
        "9 pm",
        "9",
        "9.30",
      ]) {
        yield* box.type(text);
        yield* box.blur;
        read[text] = box.shown();
        yield* box.type("");
        yield* box.blur;
      }

      expect(read).toEqual({
        "9:30pm": "9:30 PM",
        "9:30 PM": "9:30 PM",
        "21:30": "9:30 PM",
        "9:30": "9:30 AM",
        "930": "",
        "9pm": "",
        "9 pm": "",
        "9": "",
        "9.30": "",
      });
    }),
  );

  it.live("goes back to the last time when the text can't be read", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.filled.props);

      yield* box.type("teatime");
      yield* box.key("Enter");
      expect(box.input.value).toBe("teatime");
      yield* box.blur;
      expect(box.shown()).toBe("6:30 PM");
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("shows an unreadable value as empty and sends nothing", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.unreadable.props);

      yield* box.type("");
      yield* box.blur;
      yield* box.click(box.trigger);
      expect(box.picked("Hour")).toBeUndefined();
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("keeps typed text when the value changes elsewhere", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.form.props);

      yield* box.type("7:45 am");
      box.named("Change elsewhere").click();
      yield* settle;
      expect(box.input.value).toBe("7:45 am");
      yield* box.blur;
      expect(box.sent()).toBe('["07:45"]');
    }),
  );

  it.live("loses nothing typed when the form is saved at once", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.form.props);

      yield* box.type("5:20 pm");
      box.input.blur();
      box.container.querySelector("form")?.requestSubmit();
      yield* settle;
      expect(box.saved()).toBe("Saved 17:20");
    }),
  );

  it.live("does not open while disabled", () =>
    Effect.gen(function* () {
      const box = yield* mount(timeInputExamples.disabled.props);

      yield* box.click(box.trigger);
      expect(box.popup()).toBeNull();
    }),
  );
});
