import { Effect, Queue, Schema, Stream } from "effect";
import { Command, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import type { Report, Request } from "./inference.ts";
import { trained } from "./phone-model.ts";
import { preparePhoto } from "./photo.ts";
import { rememberStage } from "./scan-interruption.ts";

const processing = "Processing image and prompt";

const generatingText = "Generating text";

const Device = Schema.Literals(["webgpu", "wasm"]);

const Engine = Schema.Literals(["ocr", "256m", "500m"]);

const request = {
  singleBlock: Schema.Boolean,
  tiled: Schema.Boolean,
  engine: Engine,
  image: Schema.String,
  device: Device,
  prompt: Schema.String,
};

export const Message = UiSchema.TaggedEnum({
  ChosePhoto: { files: Schema.Array(Schema.instanceOf(File)) },
  PreparedPhoto: { image: Schema.String },
  ClickedSample: {},
  ChangedPrompt: { prompt: Schema.String },
  SelectedDevice: { device: Device },
  SelectedResolution: { tiled: Schema.Boolean },
  SelectedEngine: { engine: Engine },
  ClickedScan: {},
  ClickedRetryLayout: {},
  ClickedStop: {},
  LoadedBytes: { bytes: Schema.Finite, stage: Schema.String },
  StartedReading: { bytes: Schema.Finite, loadMs: Schema.Finite },
  GeneratedText: { text: Schema.String },
  FinishedScan: { text: Schema.String, inferenceMs: Schema.Finite },
  Failed: { error: Schema.String },
  RejectedPhoto: {},
});

const Prepare = Command.make(
  "scan/Prepare",
  { args: { file: Schema.instanceOf(File) } },
  ({ file }) =>
    Effect.tryPromise(() => preparePhoto(file)).pipe(
      Effect.match({
        onSuccess: (image) => Message.PreparedPhoto({ image }),
        onFailure: () => Message.RejectedPhoto(),
      }),
    ),
);

function received(report: Report) {
  switch (report.phase) {
    case "loading":
      return Message.LoadedBytes({ bytes: report.bytes, stage: report.stage });
    case "reading":
      return Message.StartedReading({ bytes: report.bytes, loadMs: report.loadMs });
    case "generated":
      return Message.GeneratedText({ text: report.text });
    case "done":
      return Message.FinishedScan({ text: report.text, inferenceMs: report.inferenceMs });
    case "failed":
      return Message.Failed({ error: report.error });
  }
}

/** Removing the status element releases model memory, even during a download or generation. */
const Scan = Mount.makeStream("scan/Scan", { args: request }, (_node: HTMLElement, args) =>
  Stream.callback<typeof Message.Type>((queue) =>
    Effect.callback<never>((_, signal) => {
      const worker =
        args.engine === "ocr"
          ? new Worker(new URL("./ocr.ts", import.meta.url), { type: "module" })
          : new Worker(new URL("./inference.ts", import.meta.url), { type: "module" });

      const large = args.engine === "500m";

      let leaving = false;
      let generating = false;

      if (large) {
        rememberStage("Preparing model");
        window.addEventListener(
          "beforeunload",
          () => {
            leaving = true;
          },
          { signal },
        );
      }

      signal.addEventListener(
        "abort",
        () => {
          worker.terminate();

          if (large && !leaving) rememberStage("");
        },
        { once: true },
      );
      worker.onmessage = ({ data }: MessageEvent<Report>) => {
        if (large && data.phase === "loading")
          rememberStage(data.stage + " · " + Math.round(data.bytes / 1_000_000) + " MB");

        if (large && data.phase === "reading") rememberStage(processing);

        if (large && data.phase === "generated" && !generating) {
          generating = true;
          rememberStage(generatingText);
        }

        Queue.offerUnsafe(queue, received(data));
      };

      worker.onerror = (event) =>
        Queue.offerUnsafe(
          queue,
          Message.Failed({
            error: event.message || "Could not start the model worker. Reload and try again.",
          }),
        );
      worker.postMessage(
        args.engine === "ocr"
          ? { image: args.image, singleBlock: args.singleBlock }
          : ({ ...args, engine: args.engine } satisfies Request),
      );
    }),
  ),
);

const empty = {
  singleBlock: false,
  stage: "",
  interrupted: "",
  bytes: 0,
  loadMs: 0,
  inferenceMs: 0,
  text: "",
  error: "",
  busy: false,
};

const seconds = (ms: number) => (ms ? (ms / 1000).toFixed(2) + " s" : "—");

export const Playground = Html.component({
  name: "ScheduleScan",
  props: Schema.Struct({
    sample: Schema.String,
    gpu: Schema.Boolean,
    interrupted: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    ...request,
    stage: Schema.String,
    interrupted: Schema.String,
    bytes: Schema.Finite,
    loadMs: Schema.Finite,
    inferenceMs: Schema.Finite,
    text: Schema.String,
    error: Schema.String,
    busy: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: ($) => ({
    ...empty,
    image: $.props.sample,
    interrupted: $.props.interrupted ?? "",
    engine: trained ? "500m" : "ocr",
    device: $.props.gpu ? "webgpu" : "wasm",
    tiled: false,
    prompt:
      "Read this schedule. List only active events, skipping canceled events. Write one line per event in the format YYYY-MM-DD Title.",
  }),
  update: {
    ChosePhoto: ($, { files: [file] }) =>
      file ? $.evolve(empty).run(Prepare.make({ file })) : $.model,
    PreparedPhoto: ($, { image }) => $.evolve({ image }),
    ClickedSample: ($) => $.evolve({ ...empty, image: $.props.sample }),
    ChangedPrompt: ($, { prompt }) => $.evolve({ ...empty, prompt }),
    SelectedEngine: ($, { engine }) => $.evolve({ ...empty, engine }),
    SelectedDevice: ($, { device }) => $.evolve({ ...empty, device }),
    SelectedResolution: ($, { tiled }) => $.evolve({ ...empty, tiled }),
    ClickedScan: ($) => $.evolve({ ...empty, busy: true }),
    ClickedRetryLayout: ($) =>
      $.evolve({ ...empty, busy: true, singleBlock: !$.model.singleBlock }),
    ClickedStop: ($) => $.evolve(empty),
    LoadedBytes: ($, { bytes, stage }) => $.evolve({ bytes, stage }),
    StartedReading: ($, { bytes, loadMs }) =>
      $.evolve({
        bytes,
        loadMs,
        stage: $.model.engine === "500m" ? processing : "Reading schedule",
      }),
    GeneratedText: ($, { text }) =>
      $.evolve({ text, stage: $.model.engine === "500m" ? generatingText : $.model.stage }),
    FinishedScan: ($, { text, inferenceMs }) => $.evolve({ busy: false, text, inferenceMs }),
    RejectedPhoto: ($) =>
      $.evolve({ error: "Cannot open this image. Try a JPEG or a screenshot." }),
    Failed: ($, { error }) =>
      $.evolve({
        busy: false,
        error:
          ($.model.engine === "ocr"
            ? "OCR failed."
            : $.model.loadMs && $.model.device === "webgpu"
              ? "Scan failed. Try CPU · WASM."
              : $.model.loadMs
                ? "Scan failed."
                : "Model loading failed.") +
          "\n" +
          error,
      }),
  },
  view: (h, model) => {
    const { engine, tiled, image, device, prompt, bytes, loadMs, inferenceMs, busy, error, text } =
      model;

    const ocr = engine === "ocr";
    const disabled = busy || h.isRunning(Prepare);

    const scanner = (key: typeof Engine.Type, name: string, variant: string) =>
      h.button
        .attr("aria-pressed", engine === key ? "true" : "false")
        .disabled(disabled)
        .on("click", Message.SelectedEngine({ engine: key }))
        .children(h.span(name), h.span(variant));

    const photo = (label: string, camera: boolean) =>
      h.label.class("picker").children(
        label,
        h.input
          .attrs(
            camera
              ? { type: "file", accept: "image/*", capture: "environment" }
              : { type: "file", accept: "image/*" },
          )
          .disabled(disabled)
          .value("")
          .on("change", ({ files }) => Message.ChosePhoto({ files })),
      );

    const size = bytes ? (bytes / 1_000_000).toFixed(1) + " MB" : "—";

    return h.main(
      h.header(
        h.span.class("brand").children("Fridgedoor"),
        h.span.class("badge").children(trained ? "40K schedules" : "Experiment 01"),
      ),
      h.h1("Schedule scan"),
      h.p
        .class("intro")
        .children(
          "Read dates from a photo on this device. Nothing gets uploaded or added to your calendar.",
        ),
      model.interrupted &&
        h.p
          .class("error")
          .attr("role", "status")
          .children(
            "The last 500M scan was interrupted at “" +
              model.interrupted +
              "”. Try Tesseract OCR or SmolVLM 256M on this device.",
          ),
      h.div.class("layout").children(
        h.section.class("source").children(
          h.div
            .class("row")
            .children(
              h.h2(image === h.props.sample ? "Sample schedule" : "Your photo"),
              image !== h.props.sample &&
                h.button
                  .class("link")
                  .disabled(disabled)
                  .on("click", Message.ClickedSample())
                  .children("Use sample"),
            ),
          h.div.class("mat").children(
            h.img.attrs({
              src: image,
              alt:
                image === h.props.sample
                  ? "May 2027 school dates. May 3 Book fair, May 7 Field trip, May 12 Spring concert."
                  : "Selected schedule",
            }),
          ),
          h.div.class("pickers").children(photo("Take photo", true), photo("Choose image", false)),
        ),
        h.section.class("controls").children(
          h.div
            .class("row")
            .children(
              h.h2("Scanner"),
              h.span
                .class("support")
                .children(
                  ocr ? "English · CPU" : h.props.gpu ? "WebGPU available" : "WebGPU unavailable",
                ),
            ),
          h.div
            .class("switch engines")
            .children(
              scanner("ocr", "Tesseract", "OCR"),
              scanner("256m", "SmolVLM", "256M"),
              scanner("500m", trained ? "Fine-tuned" : "SmolVLM", "500M"),
            ),
          !ocr &&
            h.div.class("switch").children(
              h.button
                .attr("aria-pressed", device === "webgpu" ? "true" : "false")
                .disabled(disabled || !h.props.gpu)
                .on("click", Message.SelectedDevice({ device: "webgpu" }))
                .children("WebGPU"),
              h.button
                .attr("aria-pressed", device === "wasm" ? "true" : "false")
                .disabled(disabled)
                .on("click", Message.SelectedDevice({ device: "wasm" }))
                .children("CPU · WASM"),
            ),
          !ocr &&
            h.div
              .class("switch")
              .attr("role", "group")
              .attr("aria-label", "Image resolution")
              .children(
                h.button
                  .attr("aria-pressed", tiled ? "false" : "true")
                  .disabled(disabled)
                  .on("click", Message.SelectedResolution({ tiled: false }))
                  .children("512 px"),
                h.button
                  .attr("aria-pressed", tiled ? "true" : "false")
                  .disabled(disabled)
                  .on("click", Message.SelectedResolution({ tiled: true }))
                  .children("1024 px · tiled"),
              ),
          !ocr &&
            h.details(
              h.summary("Model prompt"),
              h.textarea
                .attr("aria-label", "Model prompt")
                .attr("rows", "4")
                .attr("maxlength", "500")
                .value(prompt)
                .disabled(disabled)
                .on("input", ({ value }) => Message.ChangedPrompt({ prompt: value })),
            ),
          h.button
            .class("scan")
            .disabled(h.isRunning(Prepare) || (!ocr && !prompt.trim()))
            .on("click", busy ? Message.ClickedStop() : Message.ClickedScan())
            .children(busy ? "Stop scan" : "Scan schedule"),
          busy
            ? h.p
                .class("status")
                .attr("role", "status")
                .onMount(
                  Scan({ engine, tiled, image, device, prompt, singleBlock: model.singleBlock }),
                )
                .children(
                  loadMs
                    ? model.stage + "…"
                    : ocr
                      ? "Loading OCR…"
                      : bytes
                        ? model.stage + " · " + size
                        : "Starting model…",
                )
            : h.p
                .class("hint")
                .children(
                  ocr
                    ? "First scan downloads about 7 MB."
                    : engine === "500m"
                      ? "About 350 MB on first use. Running 500M can cause Safari to reload. Try OCR or 256M if that happens."
                      : "First scan downloads about 300 MB. Wi-Fi recommended.",
                ),
          error && h.div.class("error").attr("role", "alert").children(error),
          h.div
            .class("output")
            .attr("aria-live", "polite")
            .children(
              h.h2(
                ocr
                  ? model.singleBlock
                    ? "Text · One block"
                    : "Text · One column"
                  : "Raw model output",
              ),
              (inferenceMs > 0 || !!text) &&
                h.p(
                  ocr
                    ? "Check each row and the year against the image."
                    : "The model can invent dates or skip rows. Check against the image.",
                ),
              inferenceMs || text
                ? h.pre(
                    text ||
                      (ocr ? "No text found. Try a closer photo." : "The model returned no text."),
                  )
                : h.p("Check the result against the photo before using any dates."),
              ocr &&
                inferenceMs > 0 &&
                h.button
                  .class("link retry")
                  .disabled(disabled)
                  .on("click", Message.ClickedRetryLayout())
                  .children(model.singleBlock ? "Retry as one column" : "Retry as one block"),
            ),
          h.dl(
            ocr
              ? h.div(
                  h.dt("Lines"),
                  h.dd(
                    inferenceMs
                      ? String(text.split("\n").filter((line) => line.trim()).length)
                      : "—",
                  ),
                )
              : h.div(h.dt("Model files"), h.dd(size)),
            h.div(h.dt("Load time"), h.dd(seconds(loadMs))),
            h.div(h.dt(ocr ? "Reading" : "Inference"), h.dd(seconds(inferenceMs))),
          ),
        ),
      ),
    );
  },
});
