import { Effect, Option, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import { decodePhoto } from "#displays/services/private-photo-images";
import { readDisplayId } from "#displays/services/display-preferences";
import { WallAccess } from "../services/wall-access.ts";
import {
  fresh,
  freshKey,
  observeCache,
  offlineLimit,
  replaceTrust,
  trust,
  type Trust,
} from "../services/wall-cache.ts";

/** Keep a revocation check running on ordinary pages too. No fetching before a browser opts in. */
function monitor(element: HTMLElement, id: string) {
  return Effect.gen(function* () {
    const service = Option.getOrUndefined(yield* Effect.serviceOption(WallAccess));
    const view = element.ownerDocument.defaultView;

    if (!service || !view) return;

    return yield* Effect.callback<never>((_, signal) => {
      let checking = false;
      let downloading = false;
      let filled: string | undefined;
      let registered = true;

      const fill = async (record: Trust) => {
        if (filled === record.epoch || downloading || !record.offline || !record.manifest) return;
        downloading = true;

        try {
          for (const photo of record.manifest.photos.slice(0, offlineLimit)) {
            if (
              signal.aborted ||
              !fresh(record) ||
              !view.navigator.onLine ||
              !(await Effect.runPromise(service.slide(record, photo), { signal }))
            )
              return;
          }

          filled = record.epoch;
        } finally {
          downloading = false;
        }
      };

      const check = async () => {
        if (checking || signal.aborted) return;
        checking = true;

        try {
          const record = await trust(signal);

          registered = !!record?.grantId;

          if (!record?.grantId) return;

          if (record.manifest && !fresh(record)) {
            await replaceTrust(signal, record, {
              ...record,
              checked: 0,
              epoch: freshKey(),
              manifest: null,
            });
          }

          const next = await Effect.runPromise(service.refresh(id), { signal });

          if (next && view.navigator.onLine) void fill(next).catch(() => undefined);
        } finally {
          checking = false;
        }
      };

      const refresh = () => {
        void check().catch(() => undefined);
      };

      const interval = view.setInterval(() => {
        if (registered) refresh();
      }, 5000);

      signal.addEventListener("abort", () => view.clearInterval(interval), { once: true });

      for (const type of ["online", "offline", "pageshow", "storage"])
        view.addEventListener(type, refresh, { signal });
      element.ownerDocument.addEventListener("visibilitychange", refresh, { signal });
      observeCache(signal, refresh);
      refresh();
    });
  });
}

export const MonitorAlbum = Mount.make(
  "MonitorHouseholdAlbum",
  { args: { id: Schema.String } },
  (node: HTMLElement, _, changes) =>
    changes.pipe(
      Stream.switchMap(({ id }) => Stream.fromEffect(monitor(node, id))),
      Stream.runDrain,
      Effect.as(Component.noop),
    ),
);

const args = Schema.Struct({
  id: Schema.String,
  version: Schema.Natural,
  slideSeconds: Schema.Natural,
});

function play(canvas: HTMLCanvasElement, { id, version, slideSeconds }: typeof args.Type) {
  return Effect.gen(function* () {
    const service = Option.getOrUndefined(yield* Effect.serviceOption(WallAccess));
    const doc = canvas.ownerDocument;
    const view = doc.defaultView;

    if (!service || !view) return;

    return yield* Effect.callback<never>((_, signal) => {
      let request: AbortController | undefined;
      let shown: Trust | null = null;
      let position = 0;
      let deadline = 0;
      let idle = false;
      let lastFrame = Date.now();

      const clear = () => {
        request?.abort();
        shown = null;
        canvas.hidden = true;
        canvas.width = 0;
        canvas.height = 0;
      };

      const draw = async (recheck: boolean) => {
        request?.abort();
        request = new AbortController();
        const local = request.signal;

        try {
          if (doc.hidden || !canvas.isConnected || readDisplayId() !== id) return clear();

          const record = recheck
            ? await Effect.runPromise(service.refresh(id), { signal: local })
            : await trust(local);

          local.throwIfAborted();

          idle = !record?.manifest?.photos.length || record.version !== version;

          if (
            !record?.manifest ||
            record.id !== id ||
            record.version !== version ||
            !fresh(record) ||
            !record.manifest.photos.length ||
            (!view.navigator.onLine && !record.offline)
          )
            return clear();

          if (record.epoch !== shown?.epoch) position = 0;

          const photos = view.navigator.onLine
            ? record.manifest.photos
            : record.manifest.photos.slice(0, offlineLimit);

          const index = record.manifest.shuffle
            ? Math.floor(Math.random() * photos.length)
            : position % photos.length;

          const photo = photos[index];

          if (!photo) return clear();
          const data = await Effect.runPromise(service.slide(record, photo), { signal: local });
          local.throwIfAborted();

          if (!data) return clear();
          const image = await decodePhoto(data, local, true);

          try {
            const active = await Effect.runPromise(service.current(id), { signal: local });
            local.throwIfAborted();

            if (
              active?.record.epoch !== record.epoch ||
              !fresh(active.record) ||
              doc.hidden ||
              readDisplayId() !== id
            )
              return clear();
            canvas.width = image.width;
            canvas.height = image.height;
            canvas.getContext("2d")?.drawImage(image, 0, 0);
            shown = active.record;
            canvas.hidden = false;
            position = index + 1;
            deadline = Date.now() + slideSeconds * 1000;
          } finally {
            image.close();
          }
        } catch {
          if (!local.aborted) clear();
        } finally {
          if (request?.signal === local) request = undefined;
        }
      };

      const restart = () => {
        clear();
        void draw(true);
      };

      observeCache(signal, () => {
        clear();
        void draw(false);
      });
      signal.addEventListener("abort", clear, { once: true });

      for (const type of ["pageshow", "online", "offline", "storage"])
        view.addEventListener(type, restart, { signal });
      view.addEventListener("pagehide", clear, { signal });
      doc.addEventListener("visibilitychange", restart, { signal });

      const tick = async () => {
        if (idle && !shown) return;

        const now = Date.now();
        const slept = now < lastFrame || now - lastFrame > 3000;
        lastFrame = now;

        if (doc.hidden || readDisplayId() !== id) return clear();

        if (slept) return restart();

        if (shown && !fresh(shown)) return restart();

        if (request) return;

        if (!shown) {
          const record = await trust(signal);

          if (
            signal.aborted ||
            request ||
            shown ||
            !record?.manifest?.photos.length ||
            !fresh(record) ||
            record.version !== version
          )
            return;

          return draw(false);
        }

        if (now >= deadline) return draw(false);
        const previous = shown;
        const latest = await trust(signal);

        if (signal.aborted || previous !== shown) return;

        if (latest?.epoch !== shown.epoch || !fresh(latest)) return restart();
        shown = latest;
      };

      const timer = view.setInterval(() => {
        void tick().catch(clear);
      }, 1000);

      signal.addEventListener("abort", () => view.clearInterval(timer), { once: true });
      restart();
    });
  });
}

export const PlayAlbum = Mount.make(
  "PlayHouseholdAlbum",
  { args },
  (canvas: HTMLCanvasElement, _, changes) =>
    changes.pipe(
      Stream.switchMap((props) => Stream.fromEffect(play(canvas, props))),
      Stream.runDrain,
      Effect.as(Component.noop),
    ),
);
