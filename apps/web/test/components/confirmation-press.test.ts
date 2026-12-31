// @vitest-environment happy-dom
import { expect, it } from "@effect/vitest";
import { guardConfirmationPress } from "../../src/components/confirmation-press.ts";

const pointer = (target: HTMLElement, type: string) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerId: 1,
      isPrimary: true,
      bubbles: true,
      cancelable: true,
    }),
  );

const click = (target: HTMLElement, detail: number) =>
  target.dispatchEvent(new MouseEvent("click", { detail, bubbles: true, cancelable: true }));

const key = (target: HTMLElement, type: string, key: string, repeat = false) =>
  target.dispatchEvent(new KeyboardEvent(type, { key, repeat, bubbles: true, cancelable: true }));

function confirmation(pointerReadyAt = 0) {
  const root = document.createElement("div");
  const review = document.createElement("button");
  const action = document.createElement("button");
  const controller = new AbortController();
  const events: string[] = [];

  root.append(review, action);
  document.body.append(root);
  root.addEventListener("click", () => events.push("activated"), { capture: true });
  guardConfirmationPress(action, pointerReadyAt, () => events.push("ignored"), controller.signal);

  return {
    review,
    action,
    events,
    dispose: () => {
      controller.abort();
      root.remove();
    },
  };
}

it("blocks a release retargeted to the confirmation before delegated capture", () => {
  const { review, action, events, dispose } = confirmation();

  try {
    pointer(review, "pointerdown");
    pointer(action, "pointerup");
    expect(click(action, 1)).toBe(false);

    for (const attribute of ["disabled", "aria-disabled"]) {
      pointer(action, "pointerdown");
      action.setAttribute(attribute, "true");
      action.removeAttribute(attribute);
      pointer(action, "pointerup");
      expect(click(action, 1)).toBe(false);
    }

    pointer(action, "pointerdown");
    pointer(action, "pointerup");
    action.dispatchEvent(new FocusEvent("blur"));
    expect(click(action, 2)).toBe(true);

    pointer(action, "pointerdown");
    pointer(action, "pointerup");
    expect(click(action, 1)).toBe(true);
    expect(events).toEqual(["ignored", "ignored", "ignored", "activated", "activated"]);
  } finally {
    dispose();
  }
});

it("delays fresh pointer presses while allowing assistive activation", () => {
  const { action, events, dispose } = confirmation(Infinity);

  try {
    pointer(action, "pointerdown");
    pointer(action, "pointerup");
    expect(click(action, 1)).toBe(false);
    pointer(action, "pointerdown");
    pointer(action, "pointerup");
    expect(click(action, 2)).toBe(false);
    expect(click(action, 0)).toBe(true);

    action.setAttribute("aria-disabled", "true");
    expect(click(action, 0)).toBe(false);
    expect(events).toEqual(["ignored", "ignored", "activated", "ignored"]);
  } finally {
    dispose();
  }
});

it("suppresses repeated Enter and Space or a Space release started on another button", () => {
  const { review, action, events, dispose } = confirmation();

  try {
    expect(key(action, "keydown", "Enter", true)).toBe(false);
    expect(key(action, "keydown", "Enter")).toBe(true);

    key(review, "keydown", " ");
    expect(key(action, "keyup", " ")).toBe(false);
    expect(key(action, "keydown", " ")).toBe(true);
    expect(key(action, "keydown", " ", true)).toBe(false);
    expect(key(action, "keyup", " ")).toBe(true);
    expect(events).toEqual(["ignored", "ignored", "ignored"]);
  } finally {
    dispose();
  }
});

it("reads whether a wrapped button is disabled from the button inside", () => {
  const wrapper = document.createElement("div");
  const action = document.createElement("button");
  const controller = new AbortController();
  const events: string[] = [];

  wrapper.append(action);
  document.body.append(wrapper);
  wrapper.addEventListener("click", () => events.push("activated"), { capture: true });
  guardConfirmationPress(wrapper, 0, () => events.push("ignored"), controller.signal);

  try {
    action.setAttribute("aria-disabled", "true");
    pointer(action, "pointerdown");
    key(action, "keydown", " ");
    action.removeAttribute("aria-disabled");
    pointer(action, "pointerup");
    expect(click(action, 1)).toBe(false);
    expect(key(action, "keyup", " ")).toBe(false);

    pointer(action, "pointerdown");
    action.setAttribute("aria-disabled", "true");
    action.removeAttribute("aria-disabled");
    pointer(action, "pointerup");
    expect(click(action, 1)).toBe(false);

    pointer(action, "pointerdown");
    pointer(action, "pointerup");
    expect(click(action, 1)).toBe(true);
    expect(events.at(-1)).toBe("activated");
  } finally {
    controller.abort();
    wrapper.remove();
  }
});
