import { createWorker, OEM, PSM } from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import type { Report } from "./inference.ts";

function report(message: Report) {
  self.postMessage(message);
}

function failed(cause: unknown) {
  report({ phase: "failed", error: String(cause).slice(0, 400) });
}

async function readSchedule(image: string, singleBlock: boolean) {
  const start = performance.now();

  const reader = await createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: new URL(workerPath, self.location.href).href,
    workerBlobURL: false,
    langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int",
    errorHandler: failed,
  });

  try {
    await reader.setParameters({
      tessedit_pageseg_mode: singleBlock ? PSM.SINGLE_BLOCK : PSM.SINGLE_COLUMN,
    });

    const ready = performance.now();

    report({ phase: "reading", bytes: 0, loadMs: ready - start });

    const { data } = await reader.recognize(image);

    report({ phase: "done", text: data.text.trim(), inferenceMs: performance.now() - ready });
  } finally {
    await reader.terminate();
  }
}

self.onmessage = ({ data }: MessageEvent<{ image: string; singleBlock: boolean }>) => {
  readSchedule(data.image, data.singleBlock).catch(failed);
};
