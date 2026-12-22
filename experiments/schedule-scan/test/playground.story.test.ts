import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import { Message, Playground } from "../src/playground.ts";

it.effect(
  "offers CPU on devices without a GPU adapter and clears partial output when stopped",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(Playground, { sample: "sample", gpu: false });

      expect(story.model).toMatchObject({ device: "wasm", busy: false });
      story
        .send(Message.ClickedScan())
        .send(Message.StartedReading({ bytes: 123, loadMs: 50 }))
        .send(Message.GeneratedText({ text: "May 12" }));
      expect(story.model).toMatchObject({ busy: true, text: "May 12" });
      story.send(Message.ClickedStop());
      expect(story.model).toMatchObject({ busy: false, bytes: 0, text: "", loadMs: 0 });
    }),
);

it.effect("retains the result until a new input is selected", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Playground, { sample: "sample", gpu: true });

    expect(story.model.device).toBe("webgpu");
    story
      .send(Message.ClickedScan())
      .send(Message.FinishedScan({ text: "May 7", inferenceMs: 123 }));
    expect(story.model).toMatchObject({ busy: false, text: "May 7", inferenceMs: 123 });
    story.send(Message.ChangedPrompt({ prompt: "Read every row." }));
    expect(story.model).toMatchObject({ text: "", inferenceMs: 0 });
  }),
);
