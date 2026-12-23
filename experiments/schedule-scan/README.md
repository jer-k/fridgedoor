# Schedule scan

This playground compares Tesseract.js English OCR with the original SmolVLM Instruct models ([256M](https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct) and [500M](https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct)) for reading schedules in a browser. Model answers can skip rows, repeat events or invent dates. It has no calendar connection.

Run `pnpm scan:dev` from the repository root and open the printed URL. Use `pnpm scan:build` for a static build under `dist/`. PR Previews mount that build at `/schedule-scan/`. The production app build omits it.

## Phone test

1. Open the PR Preview's **Try schedule scan** link in Safari on Wi-Fi. Use the built-in sample or a photo of a fictional schedule. The Preview is public.
2. Leave **Tesseract OCR** selected and tap **Scan schedule**. The first run fetches about 7 MB. Keep the tab open. **Stop scan** terminates the worker.
3. Compare the answer to the sample's three rows. May 3 is the book fair, May 7 is the field trip and May 12 is the spring concert. Check the May 2027 heading too. If a column disappears, tap **Retry as one block**. This may recover the dates but miss a heading.
4. Select **SmolVLM 500M**, leave **512 px** selected and scan the sample with **WebGPU** if available. The first scan downloads about 500 MB. Try **CPU · WASM** if WebGPU fails. The smaller **SmolVLM 256M** downloads about 300 MB separately.
5. Try **1024 px · tiled** on the same image. It uses more memory and can take longer. Check whether each event has the right date and title, and whether the answer follows the requested format. Record device, OS, model, backend, resolution, prompt, output and timings. Use synthetic examples for shared reports.

## What runs locally

The camera and file picker use the browser's image decoder. The page redraws the image at up to 1024 pixels on its long edge and sends that copy to a dedicated worker. The worker sends text and measurements back to the page. Neither the image nor the prompt goes to a server.

Tesseract.js loads its WebAssembly runtime and English data from jsDelivr. It transcribes the prepared image and returns all recognized text, including unrelated words. **Lines** counts nonempty lines. **Reading** measures recognition time. A new scan starts in single-column mode.

SmolVLM defaults to one 512-pixel view to limit memory. Tiled mode uses four 512-pixel crops and an overview of the entire page. Transformers.js requests the pinned q4 model files from Hugging Face and ONNX Runtime from jsDelivr. Browser caching can shorten subsequent loads. Each scan uses a fresh worker to release model memory on completion or cancellation. Network access may still be required on repeat scans.

**Model files** counts bytes read through the model loader, including cached files. It excludes the runtime. **Load time** covers model and processor initialization inside the worker. **Inference** includes image preprocessing and generation, capped at 1,024 new tokens. Both sizes use the same editable prompt and greedy decoding.
