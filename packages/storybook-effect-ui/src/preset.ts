import { fileURLToPath } from "node:url";
import type { StorybookConfigRaw } from "storybook/internal/types";

/** Pairs the Vite builder with the Effect UI renderer. */
export const core = {
  builder: fileURLToPath(import.meta.resolve("@storybook/builder-vite")),
  renderer: fileURLToPath(import.meta.resolve("@fridgedoor/storybook-effect-ui/renderer/preset")),
};

/**
 * Turns off the onboarding checklist and the panels Effect UI stories don't
 * use: Interactions, without play functions, and Backgrounds, which a
 * preview's own theme replaces. The project's main config can turn them
 * back on.
 */
export const features = (
  existing: StorybookConfigRaw["features"] = {},
): StorybookConfigRaw["features"] => ({
  ...existing,
  sidebarOnboardingChecklist: false,
  menuOnboardingChecklist: false,
  interactions: false,
  backgrounds: false,
});
