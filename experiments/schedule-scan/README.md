# Schedule scan

This playground measures how well a stock [SmolVLM-256M-Instruct](https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct) can read dates in a browser. Its raw answers can skip rows, repeat events or invent dates. It has no calendar connection.

Run `pnpm scan:dev` from the repository root and open the printed URL. Use `pnpm scan:build` for a static build under `dist/`. PR Previews mount that build at `/schedule-scan/`. The production app build omits it.

## Phone test

1. Open the PR Preview's **Try schedule scan** link in Safari on Wi-Fi. Use the built-in sample or a photo of a fictional schedule. The Preview is public.
2. Note whether WebGPU is available. Tap **Scan schedule**. The first run fetches roughly 300 MB. Keep the tab open. **Stop scan** terminates the worker.
3. Compare the answer to the sample's three rows. May 3 is the book fair, May 7 is the field trip and May 12 is the spring concert. Check for omissions and extra dates.
4. Repeat on **CPU · WASM**. Try a tighter crop, a screenshot or a different prompt. Record device, OS, backend, prompt, output and timings. Use synthetic examples for shared reports.

## What runs locally

The camera and file picker use the browser's image decoder. The page redraws the image at up to 1024 pixels on its long edge and sends that copy to a dedicated worker. The worker uses one 512-pixel model input to limit memory. It sends text and measurements back to the page. Neither the image nor the prompt goes to a server.

Transformers.js requests the pinned q4 model files from Hugging Face and ONNX Runtime from jsDelivr. Browser caching can shorten subsequent loads. Each scan uses a fresh worker to release model memory on completion or cancellation. Network access may still be required on repeat scans.

**Model files** counts bytes read through the model loader, including cached files. It excludes the runtime. **Load time** covers model and processor initialization inside the worker. **Inference** includes image preprocessing and generation, capped at 128 new tokens. Small text in dense schedules can disappear at this resolution.
