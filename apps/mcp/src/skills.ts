import { Effect, Layer } from "effect";
import { McpServer } from "effect/ai";
import { skillFiles } from "./skill-files.ts";

export const skillRegistration = Layer.effectDiscard(
  Effect.forEach(
    Object.entries(skillFiles),
    ([name, markdown]) =>
      McpServer.registerSkill({
        uri: `skill://${name}/SKILL.md`,
        files: { "SKILL.md": markdown },
      }),
    { discard: true },
  ),
);
