import { DevToolsVite } from "@effect/ui-devtools/node";
import type { StorybookConfig } from "@fridgedoor/storybook/node";

const fields = ["reason", "index", "step", "motion", "playing"];

const config: StorybookConfig = {
  framework: {
    name: "@fridgedoor/storybook",
    options: { builder: { viteConfigPath: null } },
  },
  core: { disableWhatsNewNotifications: true, disableTelemetry: true },
  staticDirs: ["../public"],
  viteFinal: (config, { configType }) => {
    if (configType === "DEVELOPMENT") {
      config.plugins = [...(config.plugins ?? []), DevToolsVite.plugin({ port: 4777, fields })];
    }

    return config;
  },
  stories: [
    "../../../packages/calendar/test/**/*.stories.ts",
    "../../../packages/components/test/**/*.stories.ts",
    "../test/**/*.stories.ts",
  ],
};

export default config;
