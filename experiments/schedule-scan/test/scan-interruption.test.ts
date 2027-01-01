import { afterEach, expect, it, vi } from "vitest";
import { interruptedStage, rememberStage } from "../src/scan-interruption.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("shows an interrupted scan once and forgets any finished or stopped scan", () => {
  const store = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: store.set.bind(store),
    getItem: store.get.bind(store),
    removeItem: store.delete.bind(store),
  });

  rememberStage("Downloading decoder · 60 MB");
  rememberStage("Starting model · 347 MB");
  expect(interruptedStage()).toBe("Starting model · 347 MB");
  expect(interruptedStage()).toBe("");
  rememberStage("Reading schedule");
  rememberStage("");
  expect(interruptedStage()).toBe("");
});

it("keeps the scanner usable when session storage is unavailable", () => {
  vi.stubGlobal("sessionStorage", undefined);
  rememberStage("Loading vision");
  expect(interruptedStage()).toBe("");
});
