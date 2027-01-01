# Schedule scan

This playground compares Tesseract.js English OCR with the original SmolVLM Instruct models ([256M](https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct) and [500M](https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct)) for reading schedules in a browser. Model answers can skip rows, repeat events or invent dates. It has no calendar connection.

Run `pnpm scan:dev` from the repository root and open the printed URL. Use `pnpm scan:build` for a static build under `dist/`. PR Previews mount that build at `/schedule-scan/`. The production app build omits it.

## Phone test

1. Open the PR Preview's **Try schedule scan** link in Safari on Wi-Fi. Use the built-in sample or a photo of a fictional schedule. The Preview is public.
2. Leave **Tesseract OCR** selected and tap **Scan schedule**. The first run fetches about 7 MB. Keep the tab open. **Stop scan** terminates the worker.
3. Compare the answer to the sample's three rows. May 3 is the book fair, May 7 is the field trip and May 12 is the spring concert. Check the May 2027 heading too. If a column disappears, tap **Retry as one block**. This may recover the dates but miss a heading.
4. Select **SmolVLM 500M**, leave **512 px** selected and scan the sample with **WebGPU** if available. The first scan downloads about 350 MB. If the tab reloads, look for an interruption notice above the sample and record the stage. If the tab closes, use OCR or 256M instead of retrying 500M. The smaller **SmolVLM 256M** downloads about 300 MB separately.
5. If 512 px succeeded, try **1024 px · tiled** on the same image. It uses more memory and can take longer. Check whether each event has the right date and title, and whether the answer follows the requested format. Record device, OS, model, backend, resolution, prompt, output and timings. Use synthetic examples for shared reports.

## What runs locally

The camera and file picker use the browser's image decoder. The page redraws the image at up to 1024 pixels on its long edge and sends that copy to a dedicated worker. The worker sends text and measurements back to the page. Neither the image nor the prompt goes to a server.

Tesseract.js loads its WebAssembly runtime and English data from jsDelivr. It transcribes the prepared image and returns all recognized text, including unrelated words. **Lines** counts nonempty lines. **Reading** measures recognition time. A new scan starts in single-column mode.

SmolVLM defaults to one 512-pixel view to limit memory. Tiled mode uses four 512-pixel crops and an overview of the entire page. Transformers.js loads pinned model files from Hugging Face and ONNX Runtime from jsDelivr. The 500M model uses int8 token embeddings with a q4 decoder and vision encoder. For 500M, WebGPU uses the smaller JSPI runtime when supported and CPU uses the plain WebAssembly runtime. The 256M model uses the original q4 files. Browser caching can shorten subsequent loads. Each scan uses a fresh worker to release model memory on completion or cancellation. Network access may still be required on repeat scans.

When the browser supports writable origin-private storage, 500M downloads its three weight files one at a time before starting inference. The browser reuses complete files for that revision. Once ONNX opens all sessions, the worker releases the temporary weight buffers before preparing the image on browsers with transferable buffers. Without writable storage the standard browser loader handles the smaller files. During a 500M scan, the tab stores only the last stage and approximate MB count in session storage. Reloading can show that stage once. Stopping or finishing a scan clears it. A reload can also be manual, so this notice cannot prove a memory failure.

**Model files** counts bytes read through the model loader, including cached files. It excludes the runtime. **Load time** covers model and processor initialization inside the worker. **Inference** includes image preprocessing and generation, capped at 1,024 new tokens. Both sizes use the same editable prompt and greedy decoding.

## Compare event extraction

The target is a set of drafts a person can check against the image. For these six synthetic examples, return one ISO date and title per active event. Omit canceled events and keep multiple events on the same day. This first benchmark covers all-day events only.

Run `pnpm scan:bench` from the repository root. Install WebKit once with `pnpm exec playwright install webkit` if needed. Playwright loads the local build in desktop WebKit, feeds generated PNGs through the file picker and runs both Tesseract layouts. The usual OCR downloads still need network access. The run writes images, transcripts, predictions and per-case reports under `experiments/schedule-scan/build/benchmark/`. Each run replaces those files.

The baseline reads lines starting with an ISO date followed by a title. It skips explicit cancellations and lines with multiple ISO dates. Inspect the reports at two levels.

- `missingFields` checks for each printed date and title in the transcript, including canceled rows and repeated dates. It ignores their order. `sameTextDifferentEvents` flags identical transcripts that require different answers.
- `hits`, `missed` and `extra` compare complete date/title pairs, ignoring order, title case and repeated whitespace. Each prediction can match once. `exact` counts schedules with no misses or extras.

Cases 01 and 02 are ordinary lists. Case 03 marks a cancellation in words. Cases 04 and 05 change only which row is red. Case 06 puts the same events as 02 in two columns. These are diagnostic examples. Keep them out of training and use separate, unseen flyer designs to measure generalization.

To compare a model, give it the numbered PNGs or the corresponding text in `transcripts.json`. Keep the input type with the results. Write a JSON object keyed by all six image IDs, with arrays of events like `{"date":"2027-05-03","title":"Book fair"}`. Use `[]` when the model abstains on a whole image. Run `pnpm scan:score path/to/predictions.json` to score it without launching WebKit. For a round trip, pass the generated `column-predictions.json` to that command.

A first training experiment could predict which OCR regions belong together and which rows are canceled, using word positions and small image crops. Compare it with simple position and color rules on the same inputs. To isolate the value of visual cues, also score a model that sees only the transcript.

## First synthetic dataset

Run `pnpm scan:generate` with Playwright WebKit installed. It writes about 97 MB of JPEGs and JSON Lines manifests under the ignored `experiments/schedule-scan/build/dataset/` directory. Regeneration overwrites the same files. The seeded generator fixes the content of each schedule. Rendering depends on the installed fonts and WebKit version. Keep the same generated images when comparing models.

| Split        | Images | Purpose                                                                                  |
| ------------ | -----: | ---------------------------------------------------------------------------------------- |
| `train`      |    800 | Fit on plain lists, striped lists, stacked cards and two columns                         |
| `validation` |    100 | Compare changes on fresh schedules using the four familiar layouts                       |
| `test`       |    100 | Check generalization to dates on the right and three-column grids after choosing a model |

Every schedule has three to eight all-day events. Some have two events on the same date. Cancellations use a label or red text with a legend. The generator varies dates, fonts, rotation, shading and JPEG quality. The splits share a small English vocabulary. A separate set of real photos will still be needed to evaluate camera capture and unfamiliar language.

Each line of `train.jsonl`, `validation.jsonl` or `test.jsonl` describes one image. Resolve `image` relative to the manifest. The target `events` contains active ISO date and title pairs. The parallel `rows` and `regions` arrays include canceled rows. Each region has the printed date, cancellation flag and date and title bounds in pixels from the image's top left. Use these as supervision. Give image models only the JPEG at prediction time and use the ID to associate the answer with its image.

- Run `pnpm scan:bench validation` after generating the images to write OCR transcripts, predictions and reports under `build/benchmark/validation/` in this experiment. This runs 200 scans. The simple parser only handles ISO dates at the start of a line. A missed event with all fields present can reflect that restriction.
- Run `pnpm scan:score predictions.json validation` to score another model using the same prediction format as the six examples, keyed by every validation ID. The optional split also accepts `train` or `test`. Omit it for the six examples. The scorer derives labels from the generator, so regenerate images and predictions after changing the generator.
- For the first learning curve, train on the first 100, 400 and 800 training examples. Compare missed events, extras and entirely correct schedules on the same validation images before expanding the dataset.

## Train a date and title classifier

This experiment trains a small multilayer perceptron from random weights on the CPU. Tesseract stays fixed. The network learns to score candidate pairs for inclusion as active events. A shared parser finds dates and groups words into phrases. Both the network and the layout rules see the same candidate pairs and use the same greedy assignment with a 0.5 cutoff. Each printed date and title can be used once.

1. Run `pnpm scan:generate` if the dataset is missing or the generator changed.
2. Run `pnpm scan:collect` to read the training and validation images once. WebKit resizes each JPEG to the playground's input size and samples red ink within OCR word boxes. Three reusable Node Tesseract workers run in single-column mode with the playground's English data. The cached scans include transcripts, coordinates and ink fractions. Recollect after image or preprocessing changes.
3. Run `pnpm scan:train` to fit independent models on the first 100, 400 and 800 schedules. It writes weights, validation predictions and `results.json` under the ignored `experiments/schedule-scan/build/training/` directory. Repeating a run replaces those artifacts.
4. To replay the first held-out comparison, run `pnpm scan:collect test` and then `pnpm scan:train test`. The second command loads the frozen `mlp-100.json` and only evaluates. It writes `test-results.json` and test predictions. Use `pnpm scan:score experiments/schedule-scan/build/training/test-mlp-100-predictions.json test` to inspect individual errors.

Training labels come from the generated boxes. Both OCR centers must fall inside the corresponding regions of one active row. Only the training step reads those annotations. The eight inputs encode line membership, horizontal and vertical separation, vertical direction, two red ink measurements gated by the cancellation legend, distance to a cancellation marker and whether one sits directly below the title. The model has 12 hidden tanh units, one sigmoid output and 121 learned parameters. Seed 42 controls initialization and shuffling for 15 passes of stochastic gradient descent.

In the first local run the original line parser got 21 of 100 validation pages exactly right. The layout rules got 100 and all three networks got 99 after fixing date spacing and marker proximity using validation errors. We chose the 100-schedule network for the held-out run because the larger training sets tied it. On the 100 new-layout pages the rules recovered 521 of 529 events and the network recovered 501. Neither produced extra events. All eight imperfect network pages used dates on the right. These synthetic results cover a narrow vocabulary and layout family. Reserve fresh designs and real photos for further evaluation.

## Fine-tune SmolVLM on Apple silicon

The MLX experiment uses the playground's pinned SmolVLM-256M-Instruct revision in bfloat16. It trains rank-8 LoRA adapters on the query and value projections of all 30 language layers. The 460,800 trainable parameters start with a zero update. The image encoder, connector, token embeddings and base language weights stay frozen. Training uses image pixels and active events from the training manifest. It never uses OCR or any printed region labels.

Start from the repository root with the generated dataset. The first run needs a model download of about 500 MB. Python dependencies, model files, adapters and predictions live in the experiment's ignored build directory. The Python environment was tested with Python 3.13 on an M4 Pro.

```sh
cd experiments/schedule-scan
python3.13 -m venv build/smol-env
source build/smol-env/bin/activate
python -m pip install --upgrade pip
python -m pip install -r test/smolvlm/requirements.txt
python -u test/smolvlm/finetune.py --base
python -u test/smolvlm/finetune.py
cd ../..
pnpm scan:smol-score base epoch-1 epoch-2 epoch-3
```

The default run encodes one 512-pixel image per schedule and caches training prompt embeddings on disk. It shuffles the 800 training examples for three passes using seed 42, batch size four and AdamW at 0.0002. Only answer tokens and the end token contribute to the loss. Each pass writes an adapter under `build/smol-lora/` and greedily generates up to 320 tokens for each of the 100 validation images. Repeating the run replaces files with matching names. The scorer uses the existing ISO date and title parser. Check raw output alongside the report because unparseable text yields no drafts.

Select a checkpoint by exact validation schedules, breaking ties by total misses plus extras. From the repository root, use the same activated environment to evaluate a saved adapter. Replace the checkpoint name with the selected one. The test commands only read the held-out images for inference.

```sh
cd experiments/schedule-scan
python -u test/smolvlm/finetune.py --evaluate build/smol-lora/epoch-3.safetensors
python -u test/smolvlm/finetune.py --test --base
python -u test/smolvlm/finetune.py --test --evaluate build/smol-lora/epoch-3.safetensors
cd ../..
pnpm scan:smol-score reloaded
pnpm scan:smol-score test-base test-reloaded
```

These adapters require the pinned base weights and the same LoRA configuration. The public playground runs the original quantized ONNX model. The private 500M build below adds the adapter to the ONNX graph and needs its own accuracy and device checks.

### Expanded training run

With the original validation images and Python environment in place, run these commands from the repository root.

```sh
pnpm scan:generate expanded
experiments/schedule-scan/build/smol-env/bin/python -u experiments/schedule-scan/test/smolvlm/finetune.py --expanded
pnpm scan:smol-score expanded epoch-1 epoch-2 epoch-3
```

This generates 10,000 new training images under `build/dataset-10k/`, with 1,000 per layout. Six additional layouts vary date placement, reading order and column count. The run starts from the same pinned base model and writes adapters and validation results under `build/smol-lora-10k/`. During the first pass it encodes and trains on 400 shuffled schedules at a time, then reuses the cached embeddings for subsequent passes. Use `--expanded` with `--evaluate` and pass the expanded adapter path to keep the results separate.

The original validation and test images stay out of training. Right-hand dates and three-column grids now have close equivalents in training. Use the old test set to measure progress on known failure cases. Evaluating generalization requires fresh designs or real photos.

### Higher-resolution comparison

Use the same expanded training manifest, original validation and test splits, and pinned base weights for a fresh three-pass run. From the repository root, run

```sh
experiments/schedule-scan/build/smol-env/bin/python -u experiments/schedule-scan/test/smolvlm/finetune.py --expanded --tiled
pnpm scan:smol-score tiled epoch-1 epoch-2 epoch-3
```

The image processor resizes each schedule to 1024 × 1024 and sends four 512 × 512 tiles followed by a whole-page view. The fixed grid keeps the prompt length constant across different page shapes. Each schedule uses 320 image tokens. The first pass caches embeddings in groups of 100 schedules to limit memory use. The optimizer still updates every four schedules. Adapters and reports go under `build/smol-lora-10k-1024/`.

Choose the best validation checkpoint using the same criteria as before. For test evaluation, pass both `--expanded --tiled` along with `--test --evaluate` and the selected adapter path, then run `pnpm scan:smol-score tiled test-reloaded`.

### Mixed training run

With the original validation and test sets and the expanded training set in place, run

```sh
pnpm scan:generate hard
experiments/schedule-scan/build/smol-env/bin/python -u experiments/schedule-scan/test/smolvlm/finetune.py --mixed
pnpm scan:smol-score mixed epoch-1 epoch-2 epoch-3
```

The generator writes 10,000 additional training schedules and a 100-page challenge set to `build/dataset-hard/`. Each page has 5 to 20 entries from one month. A blank date inherits the preceding date even when the preceding event is canceled. Some pages give the year or the entire month and year only in the heading. Red text, strikethroughs, explicit labels and yellow highlighting indicate cancellations. Each page explains its convention. Challenge titles use six activities excluded from training.

The mixed run starts a new adapter on the pinned 256M base with the same 1024px tiled input. It shuffles both training manifests together for 20,000 examples per epoch. The 320-token limit covers the longest training answer. Checkpoints and reports live under `build/smol-lora-20k-1024/`.

Pick the checkpoint on the original validation split before evaluating either test. For example, if epoch 3 wins, run

```sh
cd experiments/schedule-scan
adapter=build/smol-lora-20k-1024/epoch-3.safetensors
build/smol-env/bin/python test/smolvlm/finetune.py --mixed --test --evaluate "$adapter"
build/smol-env/bin/python test/smolvlm/finetune.py --mixed --challenge --evaluate "$adapter"
cd ../..
pnpm scan:smol-score mixed test-reloaded
pnpm scan:smol-score mixed challenge-reloaded
```

For a baseline on the same challenge pages, pass `--expanded --tiled --challenge` with the previous 10,000-image adapter and score with `pnpm scan:smol-score tiled challenge-reloaded`. These synthetic examples share layout conventions with training, so measure performance on independent documents separately.

### Document training run

Keep the expanded and hard sets in place. Use the same Apple silicon environment with Pillow and the macOS supplemental fonts. From the repository root, run

```sh
pnpm scan:generate:documents
scan=experiments/schedule-scan
"$scan/build/smol-env/bin/python" -Bu "$scan/test/smolvlm/finetune.py" --documents --epochs 3
pnpm scan:smol-score documents epoch-1 epoch-2 epoch-3
```

The seeded generator writes 2,000 pages each of annual calendars and holiday lists, memos, tables, flyers and simulated photos to `build/dataset-documents/`. Photos apply perspective, uneven lighting and blur to independently generated pages. The manifest records all printed rows and the active date/title pairs in reading order. It omits bounding boxes because only the vision model consumes this dataset. Move the directory before regenerating. Keep the same JPEGs for comparisons.

The run starts a fresh adapter and shuffles only the three synthetic training manifests together. It keeps the tiled 1024px input and writes checkpoints to `build/smol-lora-30k-1024/`. Pick the epoch with the most exact validation pages, breaking ties by the fewest missed plus extra events, then the earliest epoch. Repeat the mixed evaluation commands with `--documents`, the new checkpoint directory and the `documents` scoring variant. Use `pnpm scan:real smol dev "$adapter"` with the selected adapter path from the repository root. Reserve the public test pages for the final comparison.

### Dense schedule training run

After generating the previous three sets, run these commands from the repository root.

```sh
pnpm scan:generate:dense
scan=experiments/schedule-scan
"$scan/build/smol-env/bin/python" -Bu "$scan/test/smolvlm/finetune.py" --dense --epochs 3
pnpm scan:smol-score dense epoch-1 epoch-2 epoch-3
```

The generator adds 10,000 synthetic training images in `build/dataset-dense/`. The mix includes 2,500 lists with 15–30 active events, 2,000 academic calendars, 2,000 sports schedules, 1,500 programs with unfamiliar proper names, 1,000 two-column lists and 1,000 simulated photos. It uses the first day of each range, skips canceled rows and excludes host names, venues, times and revision dates. Two-column pages read down the left column first. The photos use independent schedules with perspective, uneven lighting, blur and variable JPEG compression. Run the label tests from the experiment directory with `build/smol-env/bin/python -B -m unittest discover -s test/dataset`.

The fresh adapter sees 40,000 shuffled examples per epoch at 1024px. Training allows up to 640 answer tokens to accommodate the longest lists. Evaluation retains the previous limits of 320 tokens for the synthetic sets and 1,024 for the public development pages. Use the same checkpoint selection and evaluation procedure as the document run with `--dense`, the `dense` scoring variant and `build/smol-lora-40k-1024/`. The public benchmark stays separate from all training data.

### SmolVLM 500M at 512 px

Use the four existing training sets above for a fresh 500M adapter with the single 512 px view that ran on iPhone Safari. This changes both model size and resolution compared with the 256M tiled run.

```sh
scan=experiments/schedule-scan
"$scan/build/smol-env/bin/python" -Bu "$scan/test/smolvlm/finetune.py" --phone-500m --epochs 3
pnpm scan:smol-score phone-500m epoch-1 epoch-2 epoch-3
```

Checkpoints and settings go in `build/smol-lora-500m-40k-512/`. Keep `run.json` alongside the adapter so the public benchmark loads the matching model and resolution. Use `--phone-500m` for synthetic evaluation and `phone-500m` for scoring. The regular browser build still loads the original quantized weights.

#### Private browser test

From the experiment directory, export the selected checkpoint into an isolated static build. The export requires the pinned 500M base files from training. Install the ONNX dependency separately from the training environment.

```sh
build/smol-env/bin/python -m pip install --target build/phone-500m/deps onnx==1.24.0
PYTHONPATH=build/phone-500m/deps build/smol-env/bin/python -B test/smolvlm/export_phone.py build/smol-lora-500m-40k-512/epoch-3.safetensors
```

Serve only `build/phone-500m/site/` at the root of a private HTTPS origin. The export checks the three pinned ONNX files and adds the 64 LoRA projections to the q4 decoder. Its digest identifies the model folder and browser cache. Anyone who can reach this site can download the weights. The site defaults to **Fine-tuned 500M** at 512 px. Verify the three full May 2027 dates on the sample and try a held-out image. Compare against the MLX run before drawing conclusions about browser accuracy.

### Persistent training embeddings

Training automatically stores frozen image and prompt embeddings in SQLite under `build/smol-embeddings/`. Allow about 8.6 GB for 20,000 tiled images, 13 GB for 30,000 or 17 GB for 40,000, in addition to the JPEGs. The 10,000-image tiled run and the mixed run share entries for identical images. Validation, test and challenge images bypass this cache.

Each training chunk commits before its optimizer updates. Rerunning after an interruption reuses completed chunks and starts a fresh adapter. The log shows cumulative cache hits and misses. Reordering images or correcting labels keeps the cached embeddings valid. Changing a JPEG recomputes that image. Changing the base weights, tokenizer files, rendered prompt, image settings or encoder library versions selects a separate database. Bump the format version in `embedding_cache.py` if the encoding logic changes independently of those inputs.

Old databases stay on disk. To reclaim space, remove unused databases or the entire `build/smol-embeddings/` directory while training is stopped. The next run rebuilds missing entries. Checkpoints and datasets live outside this directory.

Run the cache tests from the experiment directory with `build/smol-env/bin/python -B -m unittest discover -s test/smolvlm`.

## Public schedule benchmark

Use `pnpm scan:real` from the repository root. The benchmark covers 50 English-language schedules from different US organizations. Each case is one complete page of a public PDF rendered as a PNG with a 1,600 pixel long edge. These inputs test document layout and language. Camera blur, glare and perspective need a separate photo evaluation.

- [Development](test/real/dev.json) contains 10 pages and 125 events. Use these for debugging, experiments and model selection. Alameda belongs here because we examined it before choosing the split.
- [Test](test/real/test.json) contains 40 pages and 593 events. Freeze the approaches before comparing them on this split. Keep both splits out of training. The labels are open so the holdout depends on how we use it.
- Both splits cover school calendars, sports, libraries, holidays, community concerts and recreation. The sample is deliberately varied and small. It does not estimate the frequency of different layouts in household photos.

Each manifest includes the source URL, PDF SHA-256, one-based page number, category, case-specific labeling scope and reference date/title pairs. The reference rows were checked against rendered pages. The models receive pixels only. The preparation step writes a separate index of image IDs and filenames. The PDF text layer, source URLs, label scopes and expected events are unavailable to the prediction functions.

### Run the comparison

Use the Python environment described above. For OCR alone, create the same virtual environment and install only the rendering requirements below. Preparation needs curl. The first OCR run downloads English data. SmolVLM needs the MLX environment. The base command downloads the pinned weights if necessary. Only the smol command needs a trained adapter.

```sh
scan=experiments/schedule-scan
"$scan/build/smol-env/bin/python" -m pip install -r "$scan/test/real/requirements.txt"
pnpm scan:real prepare dev
pnpm scan:real ocr dev
pnpm scan:real base dev 256m
pnpm scan:real base dev 500m
pnpm scan:real smol dev "$scan/build/smol-lora-20k-1024/epoch-3.safetensors"
pnpm scan:real score dev "$scan/build/real/dev/ocr-predictions.json"
```

Use `score` for any external prediction file in the same format as the synthetic benchmark. Provide exactly one array per page ID, using an empty array to abstain. Replace `dev` with `test` only for the final comparison. Preparation caches source PDFs in `build/real/pdf/` and checks their hashes on every run. If a publisher updates or removes a PDF, restore the matching cached copy. Review and version any replacement document and its labels together. Keep the local copies for repeatability.

Images, raw text, predictions and reports stay in the ignored `build/real/<split>/` directory. Repeated runs replace results with the same name. Copy reports before replacing an adapter in place. The OCR baseline uses Tesseract single-column text with a simple English line parser. It checks weekdays and infers a missing year only if the transcript has one distinct four-digit year. The MLX runner uses the existing tiled prompt and greedy decoding, allowing 1,024 output tokens for long pages. The synthetic runner retains its 320-token cap.

### Scoring conventions

Score the printed date and event title, ignoring times, locations, bylines and unrelated dates such as revision stamps. Use observed closure dates. Keep each separately listed date, including same-day events. Use the first day of a continuous range. Omit cancellations, byes, undated items and optional reading. Page scopes document decisions such as using the opponent column or repeating a shared board meeting title.

Matching ignores case, repeated whitespace and row order. Punctuation matters. An incorrect pairing costs one miss and one extra. A page is exact only when it has neither. Reports include per-category totals and per-page errors. `dateHits` and `titleHits` count each field separately with multiplicity, so a shifted row can have both fields correct. `duplicates` counts repeated predictions beyond the first on each page. `invalidDates` counts malformed or impossible dates. Diagnostics can overlap and do not remove mistakes from the score.

On the first development run, single-column OCR plus the line parser matched 24 of 125 pairs with 24 extras and two exact pages. The 20k tiled epoch 3 adapter matched four pairs with 349 extras and no exact pages. Of its predictions, 224 were repeats. At Ellsworth, the parser attached authors to book titles even though it found all ten dates. Inspect raw output before diagnosing a recognition failure.

On the ten development pages, both unmodified models matched zero of 125 date and title pairs. Only one 500M answer produced a parseable row. It had the correct date and a different title. Several other answers contained recognizable events without the requested format. Inspect the smol-base-500m-raw.json file alongside the scored report. These runs use MLX weights on the Mac. The browser uses quantized ONNX weights and can produce different answers.
