import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  agendaExamples,
  AppAgendaCases,
  AppAgendaExample,
  appAgendaExampleProps,
} from "./agenda.cases.ts";

const examples = [
  ["Timetable", agendaExamples["two-days"]],
  ["Standard list", agendaExamples.standard],
  ["Embedded", agendaExamples.embedded],
  ["Long content", agendaExamples.long],
  ["Empty", agendaExamples.empty],
] as const;

const AgendaStory = Html.component({
  name: "AgendaStory",
  props: Schema.Struct({
    ...appAgendaExampleProps.fields,
    schedule: Schema.optional(appAgendaExampleProps.fields.schedule),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, schedule = "today", ...props } = h.props;

    if (!gallery) return AppAgendaExample(h, { props: { ...props, schedule } });

    return h.div.class("grid min-w-0 grid-cols-1 items-start gap-6 xl:grid-cols-2").children(
      examples.map(([title, example]) => {
        const agenda = AppAgendaExample(h, {
          key: title,
          props: { ...example.props, galleryTitle: title },
        });

        if (example.props.layout === "embedded") return agenda;

        return h.section
          .key(title)
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            h.h2.class("m-0 font-serif text-subtitle font-heading text-ink").children(title),
            agenda,
          );
      }),
    );
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Agenda",
  component: componentStory(AgendaStory, { target: AppAgendaExample }),
  args: gallery,
  parameters: {
    controls: {
      include: ["preset", "schedule", "layout", "renderOwner", "longContent", "density"],
    },
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: fromCase(AppAgendaCases.today).args,
        "Two-day timetable": fromCase(AppAgendaCases["two-days"]).args,
        "Standard list": fromCase(AppAgendaCases.standard).args,
        Embedded: fromCase(AppAgendaCases.embedded).args,
        "Known owners": fromCase(AppAgendaCases["custom-owner"]).args,
        "Long content": fromCase(AppAgendaCases.long).args,
        "Wall density": fromCase(AppAgendaCases.wall).args,
        Empty: fromCase(AppAgendaCases.empty).args,
      },
    },
  },
  argTypes: {
    schedule: {
      control: "inline-radio",
      options: ["today", "two-days", "empty"],
      if: example,
    },
    layout: {
      control: "inline-radio",
      options: ["standard", "embedded", "timetable"],
      if: example,
    },
    renderOwner: { control: "boolean", if: example },
    longContent: { control: "boolean", if: example },
    density: {
      control: "inline-radio",
      options: ["inherit", "wall"],
      mapping: { inherit: undefined },
      if: example,
    },
    galleryTitle: { table: { disable: true } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Agenda: StoryObj = {};
