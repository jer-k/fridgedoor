/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import {
  closeToast,
  showToast,
  ToastPreview,
  ToastRegion,
} from "../../../src/components/ui/toast.ts";

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const closedApi = <M>(h: Html.H<M>, hinted: View.Element<M, Hints>) => {
  const options = { children: [] };

  // @ts-expect-error: there is no class option.
  ToastRegion(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no position option.
  ToastRegion(h, { ...options, position: "top" });
  // @ts-expect-error: there is no limit option.
  ToastRegion(h, { ...options, limit: 5 });
  // @ts-expect-error: there is no timeout option.
  showToast({ id: "a", title: "Saved", timeout: 100 });
  // @ts-expect-error: there is no action option.
  showToast({ id: "a", title: "Saved", action: "Undo" });
  // @ts-expect-error: there is no info tone.
  showToast({ id: "a", title: "Saved", tone: "info" });
  // @ts-expect-error: a toast needs an id.
  showToast({ title: "Saved" });
  // @ts-expect-error: a finished element takes no classes.
  ToastPreview(h, { title: "Saved" }).class("wide");

  const region = ToastRegion(h, { children: [hinted] });
  // @ts-expect-error: a child's service requirement is kept.
  const free: View.Node<M> = region;

  return [region, free];
};

describe("Toast", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it("gives each tone its own timing and announcement", () => {
    expect(showToast({ id: "a", title: "Saved" }).toast).toMatchObject({ priority: "low" });
    expect(showToast({ id: "a", title: "Saved" }).toast.timeout).toBeUndefined();
    expect(showToast({ id: "a", title: "Failed", tone: "danger" }).toast).toMatchObject({
      timeout: 0,
      priority: "high",
      type: "danger",
    });
    expect(showToast({ id: "a", title: "Saving…", tone: "loading" }).toast.type).toBe("loading");
    expect(closeToast("a")).toMatchObject({ id: "a" });
  });
});
