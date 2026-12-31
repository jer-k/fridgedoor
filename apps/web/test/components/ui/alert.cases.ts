import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Alert, alertTones, type AlertTone } from "../../../src/components/ui/alert.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedSave: {},
  PressedAction: { label: Schema.String },
});

const model = Schema.Struct({
  saves: Schema.Int,
  retries: Schema.Int,
  lastAction: Schema.NullOr(Schema.String),
});

const init = () => ({ saves: 0, retries: 0, lastAction: null });

const feedback = (h: Html.H<typeof Message.Type>, label: string | null, retries: number) =>
  label !== null &&
  h.output
    .class("text-caption text-muted")
    .children(label === "Try again" ? `Retries: ${retries}` : `${label} pressed.`);

const makeExample = (name: string, showGallery: boolean) =>
  Html.component({
    name,
    props: Schema.Struct({
      tone: Schema.optional(Schema.Literals(alertTones)),
      title: Schema.optional(Schema.String),
      message: Schema.optional(Schema.String),
      action: Schema.optional(Schema.String),
      live: Schema.optional(Schema.Boolean),
      afterPress: Schema.optional(Schema.Boolean),
      narrow: Schema.optional(Schema.Boolean),
      gallery: Schema.optional(Schema.Boolean),
    }),
    model,
    message: Message,
  }).make({
    init,
    update: {
      PressedSave: ($) => $.evolve({ saves: $.model.saves + 1 }),
      PressedAction: ($, { label }) =>
        $.evolve({
          lastAction: label,
          retries: $.model.retries + (label === "Try again" ? 1 : 0),
        }),
    },
    view: (h, { saves, retries, lastAction }) => {
      const { tone, title, message, action, live, afterPress, narrow, gallery } = h.props;

      if (gallery ?? showGallery) return alertGallery(h, { saves, retries, lastAction });

      const shown = afterPress !== true || saves > 0;
      const resolvedMessage = message ?? "";

      const shared = {
        tone: tone ?? "info",
        title: title === "" ? undefined : title,
        action:
          action === undefined || action === ""
            ? undefined
            : Button(h, { label: action, onPress: Message.PressedAction({ label: action }) }),
      };

      return h.div.class("grid grid-cols-1 gap-5 p-4").children(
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
            : Alert(h, { ...shared, message: resolvedMessage }),
        ),
        feedback(h, lastAction, retries),
      );
    },
  });

const failed = {
  tone: "danger" as const,
  title: "Couldn't save the dinner",
  message: "Check the connection and try again.",
};

export const alertExamples = {
  gallery: {
    props: {
      gallery: true,
    },
  },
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

export const AlertExample = makeExample("AlertExample", false);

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

const toneGrid =
  "grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-start gap-4";

const exampleGrid =
  "grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-6";

const narrowStack = "grid w-full max-w-88 grid-cols-1 items-start gap-3";

const alertGallery = (
  h: Html.H<typeof Message.Type>,
  { saves, retries, lastAction }: typeof model.Type,
) => {
  const action = (label: string) => Button(h, { label, onPress: Message.PressedAction({ label }) });

  return h.div.class("mx-auto grid w-full max-w-304 grid-cols-1 gap-6").children(
    ShowcaseRow(
      h,
      "Message only",
      h.div
        .class(toneGrid)
        .children(...alertTones.map((tone) => Alert(h, { tone, message: samples[tone].message }))),
    ),
    ShowcaseRow(
      h,
      "With a title",
      h.div
        .class(toneGrid)
        .children(
          ...alertTones.map((tone) =>
            Alert(h, { tone, title: samples[tone].title, message: samples[tone].message }),
          ),
        ),
    ),
    h.div.class(exampleGrid).children(
      h.div.class("grid grid-cols-1 items-start gap-6").children(
        ShowcaseRow(
          h,
          "With an action",
          h.div.class("grid w-full grid-cols-1 gap-5").children(
            ...alertTones.map((tone) =>
              Alert(h, {
                tone,
                title: samples[tone].title,
                message: samples[tone].message,
                action: action(samples[tone].action),
              }),
            ),
          ),
        ),
        ShowcaseRow(
          h,
          "Live message",
          h.div.class(narrowStack).children(
            h.div.children(
              Button(h, {
                label: "Save dinner",
                variant: "primary",
                onPress: Message.PressedSave(),
              }),
            ),
            Alert(h, {
              ...failed,
              live: true,
              message: saves > 0 ? failed.message : undefined,
            }),
          ),
        ),
      ),
      ShowcaseRow(
        h,
        "Long wrapping content",
        h.div.class(narrowStack).children(
          Alert(h, {
            tone: "warning",
            title: alertExamples.long.props.title,
            message: alertExamples.long.props.message,
            action: action("Open Thursday"),
          }),
          Alert(h, {
            tone: "danger",
            title: alertExamples.unbroken.props.title,
            message: alertExamples.unbroken.props.message,
            action: action("Try again"),
          }),
        ),
      ),
    ),
    feedback(h, lastAction, retries),
  );
};

export const AlertShowcase = makeExample("AlertShowcase", true);

export const showcase: Showcase = { group: "Feedback", name: "Alert", component: AlertShowcase };
