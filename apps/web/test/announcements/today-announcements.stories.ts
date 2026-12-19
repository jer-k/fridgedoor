import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TodayAnnouncementsNoDeps } from "../../src/announcements/today-announcements.ts";
import { AnnouncementsCases } from "./today-announcements.cases.ts";

const fixture = fromCase(AnnouncementsCases.household);

const meta: Meta = {
  title: "App/Today/Announcements",
  component: componentStory(fixture.component, { target: TodayAnnouncementsNoDeps }),
  args: fixture.args,
  parameters: { effect: { layer: fixture.layer } },
};

export default meta;

/** Preview pinned notes and manage the shared announcements list. */
export const AnnouncementBoard: StoryObj = { name: "Announcement board" };
