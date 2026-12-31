import { DevToolsVite } from "@effect/ui-devtools/node";
import tailwindcss from "@tailwindcss/vite";
import type { StorybookConfig } from "@fridgedoor/storybook-effect-ui/node";
import { legacyLayer } from "../legacy-layer.ts";

const fields = ["reason", "index", "step", "motion", "playing"];

const config: StorybookConfig = {
  framework: {
    name: "@fridgedoor/storybook-effect-ui",
    options: { builder: { viteConfigPath: null } },
  },
  core: { disableWhatsNewNotifications: true, disableTelemetry: true },
  staticDirs: ["../public"],
  addons: ["@storybook/addon-a11y", "@storybook/addon-docs"],
  viteFinal: (config, { configType }) => {
    config.plugins = [...(config.plugins ?? []), legacyLayer(), tailwindcss()];

    if (configType === "DEVELOPMENT") {
      config.plugins.push(DevToolsVite.plugin({ port: 4777, fields }));
    }

    return config;
  },
  storySorts: [{ order: ["Foundations", "App", ["Components", ["UI", "*"], "*"], "*"] }],
  stories: [
    "../../../packages/calendar/test/**/*.stories.ts",
    "../../../packages/components/test/**/*.stories.ts",
    "../test/**/*.stories.ts",
    "../test/components/*.mdx",
    "../test/*/components/*.mdx",
    "../test/components/ui/*.mdx",
  ],
};

export default config;
