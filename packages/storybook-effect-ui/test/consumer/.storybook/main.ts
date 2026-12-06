import { defineMain } from "@fridgedoor/storybook-effect-ui/node";

export default defineMain({
  framework: { name: "@fridgedoor/storybook-effect-ui", options: {} },
  core: { disableWhatsNewNotifications: true },
  stories: ["../*.stories.ts"],
});
