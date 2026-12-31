/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { FieldControl } from "../../../src/components/ui/field.ts";
import { Textarea } from "../../../src/components/ui/textarea.ts";
import { textareaExamples, TextareaExample } from "./textarea.cases.ts";

const textbox = (name: string) => HtmlLocator.role("textbox", { name });

const closedApi = <M>(h: Html.H<M>, field: FieldControl, onInput: (value: string) => M) => {
  const options = { field, value: "", onInput };

  // @ts-expect-error: there is no class option.
  Textarea(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no className option.
  Textarea(h, { ...options, className: "wide" });
  // @ts-expect-error: there is no style option.
  Textarea(h, { ...options, style: {} });
  // @ts-expect-error: a finished element takes no classes.
  Textarea(h, options).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Textarea(h, options).style({});
  // @ts-expect-error: the field is required, so no box goes unlabelled.
  Textarea(h, { value: "", onInput });
  // @ts-expect-error: the value is required.
  Textarea(h, { field, onInput });
  // @ts-expect-error: the input handler is required.
  Textarea(h, { field, value: "" });
  // @ts-expect-error: disabling is the Field's job.
  Textarea(h, { ...options, disabled: true });
  // @ts-expect-error: growing replaces resizing.
  Textarea(h, { ...options, resize: true });
};

/* oxlint-enable fridgedoor/no-library-restyle */

describe("Textarea", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is named by the Field's label and sends each edit, lines and all", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TextareaExample, textareaExamples.empty.props);

      scene
        .expect(textbox("Notes"))
        .toHaveAttributes({
          placeholder: "Anything the family should know",
          rows: "3",
          dir: "auto",
          autocapitalize: "sentences",
          spellcheck: "true",
          required: false,
          maxlength: false,
          readonly: false,
          "aria-invalid": false,
        })
        .type(textbox("Notes"), "Milk\nEggs")
        .expect(textbox("Notes"))
        .toHaveValue("Milk\nEggs");
    }),
  );

  it.effect("is described by the hint and error, and marked invalid by the error", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TextareaExample, {
        ...textareaExamples.hint.props,
        error: "Write a note first",
      });

      scene
        .expect(textbox("Wall note"))
        .toHaveAttribute("aria-describedby", /^\S*description\S* \S*error\S*$/)
        .expect(textbox("Wall note"))
        .toHaveAttribute("aria-invalid", "true");
    }),
  );

  it.effect("sends nothing while the Field is disabled", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TextareaExample, textareaExamples.disabled.props);

      scene.expect(textbox("Unavailable note")).toBeDisabled();

      expect(() => scene.type(textbox("Unavailable note"), "Tacos")).toThrow(
        /nothing handles "input"/,
      );
    }),
  );

  it.effect("sends nothing while read-only, and stays enabled", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TextareaExample, textareaExamples.readOnly.props);
      const box = textbox("Items from removed list");

      scene.expect(box).toHaveAttributes({ readonly: "", disabled: false });

      expect(() => scene.type(box, "Tacos")).toThrow(/nothing handles "input"/);
    }),
  );

  it.effect("passes on the lines and optional native attributes", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TextareaExample, {
        ...textareaExamples.empty.props,
        rows: 1,
        required: true,
        maxLength: 1000,
      });

      scene
        .expect(textbox("Notes"))
        .toHaveAttributes({ rows: "1", required: "", maxlength: "1000" });
    }),
  );
});
