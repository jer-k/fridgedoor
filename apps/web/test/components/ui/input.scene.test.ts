/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { FieldControl } from "../../../src/components/ui/field.ts";
import { FocusSearch, Input, inputKinds } from "../../../src/components/ui/input.ts";
import { inputExamples, InputExample } from "./input.cases.ts";

const textbox = (name: string) => HtmlLocator.role("textbox", { name });

const closedApi = <M>(h: Html.H<M>, field: FieldControl, onInput: (value: string) => M) => {
  const options = { field, value: "", onInput };

  // @ts-expect-error: there is no class option.
  Input(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no className option.
  Input(h, { ...options, className: "wide" });
  // @ts-expect-error: there is no style option.
  Input(h, { ...options, style: {} });
  // @ts-expect-error: a finished element takes no classes.
  Input(h, options).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Input(h, options).style({});
  // @ts-expect-error: the field is required, so no input goes unlabelled.
  Input(h, { value: "", onInput });
  // @ts-expect-error: the value is required.
  Input(h, { field, onInput });
  // @ts-expect-error: the input handler is required.
  Input(h, { field, value: "" });
  const formOnly = { name: "code", resetKey: "1" };

  // @ts-expect-error: a form-only code cannot echo model text.
  Input(h, { field, formOnly, value: "" });
  // @ts-expect-error: edits to a form-only code cannot send messages.
  Input(h, { field, formOnly, onInput });
  // @ts-expect-error: numbers have their own component.
  Input(h, { ...options, kind: "number" });
  // @ts-expect-error: dates have their own component.
  Input(h, { ...options, kind: "date" });
  // @ts-expect-error: disabling is the Field's job.
  Input(h, { ...options, disabled: true });
  // @ts-expect-error: the keyboard comes from the kind.
  Input(h, { ...options, inputMode: "decimal" });
  // @ts-expect-error: the Enter key takes a fixed set of labels.
  Input(h, { ...options, enterKey: "go" });
};

/* oxlint-enable fridgedoor/no-library-restyle */

const attributes = {
  text: {
    type: "text",
    dir: "auto",
    inputmode: false,
    autocapitalize: "sentences",
    autocorrect: "on",
    spellcheck: "true",
    enterkeyhint: false,
  },
  search: {
    type: "search",
    dir: "auto",
    inputmode: false,
    autocapitalize: "none",
    autocorrect: "off",
    spellcheck: "false",
    enterkeyhint: "search",
  },
  email: {
    type: "email",
    dir: false,
    inputmode: false,
    autocapitalize: "none",
    autocorrect: "off",
    spellcheck: "false",
    enterkeyhint: false,
  },
  url: {
    type: "url",
    dir: false,
    inputmode: false,
    autocapitalize: "none",
    autocorrect: "off",
    spellcheck: "false",
    enterkeyhint: false,
  },
  password: {
    type: "password",
    dir: false,
    inputmode: false,
    autocapitalize: "none",
    autocorrect: "off",
    spellcheck: "false",
    enterkeyhint: false,
  },
  numeric: {
    type: "text",
    dir: "ltr",
    inputmode: "numeric",
    autocapitalize: "none",
    autocorrect: "off",
    spellcheck: "false",
    enterkeyhint: false,
  },
  decimal: {
    type: "text",
    dir: "ltr",
    inputmode: "decimal",
    autocapitalize: "none",
    autocorrect: "off",
    spellcheck: "false",
    enterkeyhint: false,
  },
} as const;

const element = HtmlLocator.label("Dinner name");

describe("Input", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is named by the Field's label and sends each edit", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InputExample, inputExamples.empty.props);

      scene
        .expect(textbox("Dinner name"))
        .toHaveAttributes({
          placeholder: "Sheet-pan chicken",
          autocomplete: "off",
          required: false,
          maxlength: false,
          "aria-invalid": false,
        })
        .type(textbox("Dinner name"), "Tacos")
        .expect(textbox("Dinner name"))
        .toHaveValue("Tacos");
    }),
  );

  it.effect("is described by the hint and error, and marked invalid by the error", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InputExample, {
        ...inputExamples.hint.props,
        error: "Give the dinner a name",
      });

      scene
        .expect(textbox("Dinner name"))
        .toHaveAttribute("aria-describedby", /^\S*description\S* \S*error\S*$/)
        .expect(textbox("Dinner name"))
        .toHaveAttribute("aria-invalid", "true");
    }),
  );

  it.effect("sends nothing while the Field is disabled", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InputExample, inputExamples.disabledFilled.props);

      scene.expect(textbox("Dinner name")).toBeDisabled();

      expect(() => scene.type(textbox("Dinner name"), "Tacos")).toThrow(/nothing handles "input"/);
    }),
  );

  it.effect("sends nothing while read-only, and stays enabled", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InputExample, inputExamples.readOnly.props);
      const box = textbox("Recipe link");

      scene.expect(box).toHaveAttributes({ readonly: "", disabled: false });

      expect(() => scene.type(box, "Tacos")).toThrow(/nothing handles "input"/);
    }),
  );

  it.effect("leaves a form-only code to the browser without sending edits", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InputExample, inputExamples.formOnly.props);
      const box = textbox("Pairing code");
      scene.expect(box).toHaveAttributes({
        name: "code",
        type: "text",
        value: false,
        autocomplete: "off",
        autocorrect: "off",
        autocapitalize: "characters",
        spellcheck: "false",
        "aria-describedby": /description/,
      });
      expect(() => scene.type(box, "ABC")).toThrow(/nothing handles "input"/);

      const disabled = yield* HtmlScene.make(InputExample, {
        ...inputExamples.formOnly.props,
        disabled: true,
      });

      disabled.expect(box).toBeDisabled();
    }),
  );

  it.effect("keeps a decimal exactly as typed", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InputExample, inputExamples.decimal.props);
      const box = textbox("Weekly amount");

      for (const typed of ["12.50", "-12.50", "007.", "1,5"]) {
        scene.type(box, typed).expect(box).toHaveValue(typed);
      }
    }),
  );

  it.effect("leaves numeric drafts for the page to validate", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InputExample, inputExamples.numeric.props);
      const box = textbox("Portions");

      for (const typed of ["004", "00", "4.5", ""]) {
        scene.type(box, typed).expect(box).toHaveValue(typed);
      }
    }),
  );

  it.effect("omits the clear action for disabled and read-only searches", () =>
    Effect.gen(function* () {
      for (const state of [{ disabled: true }, { readOnly: true }]) {
        const scene = yield* HtmlScene.make(InputExample, {
          ...inputExamples.searchFilled.props,
          ...state,
        });

        scene
          .expectMount(FocusSearch({}))
          .expect(HtmlLocator.role("searchbox"))
          .toHaveValue("Tacos");
        scene.expect(HtmlLocator.role("button", { name: "Clear search" })).toBeAbsent();
      }
    }),
  );

  it.effect("passes on the optional native attributes", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InputExample, {
        ...inputExamples.empty.props,
        required: true,
        maxLength: 80,
        enterKey: "next",
      });

      scene
        .expect(textbox("Dinner name"))
        .toHaveAttributes({ required: "", maxlength: "80", enterkeyhint: "next" });
    }),
  );

  for (const kind of inputKinds) {
    it.effect(`sets the ${kind} keyboard and browser help`, () =>
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InputExample, { label: "Dinner name", kind });

        if (kind === "search") scene.expectMount(FocusSearch({}));

        scene.expect(element).toHaveAttributes(attributes[kind]);
      }),
    );
  }
});
