import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Alert, alertTones, type AlertTone } from "../../../src/components/ui/alert.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedSave: {},
  PressedRetry: {},
});

const model = Schema.Struct({ saves: Schema.Int, retries: Schema.Int });

const init = () => ({ saves: 0, retries: 0 });

const stack = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div
    .class("fd-showcase")
    .style({ inlineSize: "100%" })
    .children(...children);

export const AlertExample = Html.component({
  name: "AlertExample",
  props: Schema.Struct({
    tone: Schema.Literals(["info", "success", "warning", "danger"]),
    title: Schema.optional(Schema.String),
    message: Schema.String,
    action: Schema.optional(Schema.String),
    live: Schema.optional(Schema.Boolean),
    afterPress: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedSave: ($) => $.evolve({ saves: $.model.saves + 1 }),
    PressedRetry: ($) => $.evolve({ retries: $.model.retries + 1 }),
  },
  view: (h, { saves, retries }) => {
    const { tone, title, message, action, live, afterPress, narrow } = h.props;

    const shown = afterPress !== true || saves > 0;

    const shared = {
      tone,
      title: title === "" ? undefined : title,
      action:
        action === undefined || action === ""
          ? undefined
          : Button(h, { label: action, onPress: Message.PressedRetry() }),
    };

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div.class(narrow === true ? "fd-showcase-narrow" : "fd-showcase").children(
          afterPress === true &&
            h.div.children(
              Button(h, {
                label: "Save dinner",
                variant: "primary",
                onPress: Message.PressedSave(),
              }),
            ),
          live === true || afterPress === true
            ? Alert(h, { ...shared, live: true, message: shown ? message : undefined })
            : Alert(h, { ...shared, message }),
        ),
        h.output(`Retries: ${retries}`),
      );
  },
});

const failed = {
  tone: "danger" as const,
  title: "Couldn't save the dinner",
  message: "Check the connection and try again.",
};

/** Alert props for the workbench, the story and tests. */
export const alertExamples = {
  info: { props: { tone: "info", message: "Dinners repeat every week until you change them." } },
  success: { props: { tone: "success", title: "Saved", message: "Tacos are on Thursday." } },
  warning: {
    props: { tone: "warning", message: "The school calendar hasn't synced since Monday." },
  },
  danger: { props: failed },
  action: { props: { ...failed, action: "Try again" } },
  long: {
    props: {
      tone: "warning",
      title: "The dentist and swimming practice are both on Thursday afternoon",
      message:
        "Ask someone else to do the pickup, or move one of them. The calendar keeps both until you do.",
      action: "Open Thursday",
      narrow: true,
    },
  },
  unbroken: {
    props: {
      tone: "danger",
      title: "Supercalifragilisticexpialidocioushousehold",
      message: "https://calendar.example.com/feeds/supercalifragilisticexpialidocious.ics",
      action: "Try again",
      narrow: true,
    },
  },
  appears: { props: { ...failed, action: "Try again", afterPress: true } },
} as const;

/** Alert states as cases. */
export const AlertCases = Case.make(AlertExample, alertExamples);

type Sample = { readonly title: string; readonly message: string; readonly action: string };

const samples: Record<AlertTone, Sample> = {
  info: { title: "Holiday week", message: "School is out until January.", action: "Open calendar" },
  success: { title: "Saved", message: "Tacos are on Thursday.", action: "View week" },
  warning: {
    title: "Feed is out of date",
    message: "It last synced on Monday.",
    action: "Sync now",
  },
  danger: { title: failed.title, message: failed.message, action: "Try again" },
};

/** Every tone and layout of Alert, for the library overview. */
export const AlertShowcase = Html.component({
  name: "AlertShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedSave: ($) => $.evolve({ saves: $.model.saves + 1 }),
    PressedRetry: ($) => $.evolve({ retries: $.model.retries + 1 }),
  },
  view: (h, { saves, retries }) => {
    const retry = Message.PressedRetry();

    return h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "Tones",
        stack(h, ...alertTones.map((tone) => Alert(h, { tone, message: samples[tone].message }))),
      ),
      ShowcaseRow(
        h,
        "With a title",
        stack(
          h,
          ...alertTones.map((tone) =>
            Alert(h, { tone, title: samples[tone].title, message: samples[tone].message }),
          ),
        ),
      ),
      ShowcaseRow(
        h,
        "With an action",
        stack(
          h,
          ...alertTones.map((tone) =>
            Alert(h, {
              tone,
              title: samples[tone].title,
              message: samples[tone].message,
              action: Button(h, {
                label: samples[tone].action,
                variant: tone === "info" || tone === "success" ? "quiet" : "secondary",
                onPress: retry,
              }),
            }),
          ),
        ),
      ),
      ShowcaseRow(
        h,
        "Long and unbroken text in 320px",
        h.div.class("fd-showcase-narrow").children(
          Alert(h, {
            tone: "warning",
            title: alertExamples.long.props.title,
            message: alertExamples.long.props.message,
            action: Button(h, { label: "Open Thursday", onPress: retry }),
          }),
          Alert(h, {
            tone: "danger",
            title: alertExamples.unbroken.props.title,
            message: alertExamples.unbroken.props.message,
            action: Button(h, { label: "Try again", variant: "quiet", onPress: retry }),
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Appears after a press",
        stack(
          h,
          h.div.children(
            Button(h, { label: "Save dinner", variant: "primary", onPress: Message.PressedSave() }),
          ),
          Alert(h, {
            ...failed,
            live: true,
            message: saves > 0 ? failed.message : undefined,
          }),
        ),
      ),
      h.output(`Retries: ${retries}`),
    );
  },
});

/** Alert's entry in the library overview. */
export const showcase: Showcase = { group: "Feedback", name: "Alert", component: AlertShowcase };
