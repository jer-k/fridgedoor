import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import { Message, Playground } from "../src/playground.ts";

it.effect(
  "offers CPU on devices without a GPU adapter and clears partial output when stopped",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(Playground, { sample: "sample", gpu: false });

      story.send(Message.SelectedEngine({ engine: "256m" }));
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

    story.send(Message.SelectedEngine({ engine: "256m" }));
    expect(story.model.device).toBe("webgpu");
    story
      .send(Message.ClickedScan())
      .send(Message.FinishedScan({ text: "May 7", inferenceMs: 123 }));
    expect(story.model).toMatchObject({ busy: false, text: "May 7", inferenceMs: 123 });
    story.send(Message.ChangedPrompt({ prompt: "Read every row." }));
    expect(story.model).toMatchObject({ text: "", inferenceMs: 0 });
  }),
);

it.effect("retries OCR on the same image and clears stale results when switching engines", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Playground, { sample: "sample", gpu: true });

    expect(story.model).toMatchObject({ engine: "ocr", singleBlock: false });
    story
      .send(Message.PreparedPhoto({ image: "photo" }))
      .send(Message.ClickedScan())
      .send(Message.FinishedScan({ text: "Book fair", inferenceMs: 120 }))
      .send(Message.ClickedRetryLayout());
    expect(story.model).toMatchObject({
      image: "photo",
      busy: true,
      singleBlock: true,
      text: "",
      inferenceMs: 0,
    });
    story
      .send(Message.FinishedScan({ text: "May 3 Book fair", inferenceMs: 80 }))
      .send(Message.SelectedEngine({ engine: "256m" }));
    expect(story.model).toMatchObject({
      engine: "256m",
      image: "photo",
      busy: false,
      singleBlock: false,
      text: "",
      inferenceMs: 0,
    });
  }),
);

it.effect("switches model size and resolution without losing the photo, prompt or device", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Playground, { sample: "sample", gpu: true });
    story
      .send(Message.PreparedPhoto({ image: "photo" }))
      .send(Message.SelectedEngine({ engine: "256m" }))
      .send(Message.ChangedPrompt({ prompt: "Read each line." }))
      .send(Message.SelectedDevice({ device: "wasm" }))
      .send(Message.ClickedScan())
      .send(Message.StartedReading({ bytes: 250, loadMs: 10 }))
      .send(Message.FinishedScan({ text: "old", inferenceMs: 200 }))
      .send(Message.SelectedEngine({ engine: "500m" }));
    expect(story.model).toMatchObject({
      engine: "500m",
      tiled: false,
      bytes: 0,
      loadMs: 0,
      inferenceMs: 0,
      text: "",
    });
    story
      .send(Message.ClickedScan())
      .send(Message.Failed({ error: "Failed" }))
      .send(Message.SelectedResolution({ tiled: true }));
    expect(story.model).toMatchObject({
      engine: "500m",
      image: "photo",
      device: "wasm",
      prompt: "Read each line.",
      tiled: true,
      error: "",
    });
  }),
);

it.effect("opens on OCR after a 500M interruption and clears the notice on the next scan", () =>
  Effect.gen(function* () {
    const interrupted = "Loading decoder · 347 MB";
    const story = yield* Story.make(Playground, { sample: "sample", gpu: true, interrupted });

    expect(story.model).toMatchObject({ engine: "ocr", interrupted, busy: false });
    story.send(Message.ClickedScan());
    expect(story.model).toMatchObject({ interrupted: "", busy: true });
  }),
);

it.effect("separates image preparation, model processing and the first text in a 500M scan", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Playground, { sample: "sample", gpu: true });
    story
      .send(Message.SelectedEngine({ engine: "500m" }))
      .send(Message.ClickedScan())
      .send(Message.LoadedBytes({ bytes: 100, stage: "Preparing image" }));
    expect(story.model.stage).toBe("Preparing image");
    story.send(Message.StartedReading({ bytes: 100, loadMs: 40 }));
    expect(story.model.stage).toBe("Processing image and prompt");
    story.send(Message.GeneratedText({ text: "May " }));
    expect(story.model.stage).toBe("Generating text");
    story.send(Message.ClickedStop());
    expect(story.model.stage).toBe("");
  }),
);
