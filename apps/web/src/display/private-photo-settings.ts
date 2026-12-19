import { DisplayId } from "@fridgedoor/domain/displays";
import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { Html } from "effect/ui/html";
import {
  allowsPrivatePhotos,
  observePrivatePhotos,
  privatePhotoRequests,
  type PhotoAccess,
} from "./private-photo-access.ts";
import { photoLimit, preparePhotos } from "./private-photo-images.ts";
import { removePhotos, replacePhotos, setPhotoApproval } from "./private-photo-store.ts";
import "./private-photo-settings.css";

const ManagePrivatePhotos = Mount.make(
  "PrivatePhotoSettings",
  { args: { id: Schema.NullOr(DisplayId) } },
  (panel: HTMLElement, { id }) =>
    Effect.gen(function* () {
      const document = panel.ownerDocument;
      const heading = document.createElement("h2");
      heading.textContent = "Private photos on this browser";
      const description = document.createElement("p");
      description.textContent =
        "Your server operator must allow private photos. Choose up to six JPEGs (12 MiB each), then approve playback in this browser. Only resized copies are stored here.";
      const status = document.createElement("p");
      status.setAttribute("role", "status");
      const error = document.createElement("p");
      error.setAttribute("role", "alert");

      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/jpeg,.jpg,.jpeg";
      input.multiple = true;
      input.hidden = true;

      const button = (label: string) => {
        const element = document.createElement("button");
        element.type = "button";
        element.className = "display-settings-switch";
        element.textContent = label;

        return element;
      };

      const choose = button("Choose private photos");
      const approve = button("Approve playback on this browser");
      const remove = button("Remove private photos from this browser");
      const actions = document.createElement("div");
      actions.className = "private-photo-actions";
      actions.append(choose, approve, remove);

      const operations = privatePhotoRequests();
      let busy = false;
      let pickerVersion: number | undefined;
      let removed = false;

      let state: PhotoAccess = {
        capability: null,
        collection: null,
        storageUnavailable: false,
      };

      const render = () => {
        const { capability, collection, storageUnavailable } = state;
        const allowed = capability?.privatePhotosAllowed === true;
        const matching = collection !== null && collection.displayId === id;
        const approved = allowed && matching && collection.approvedVersion === capability.version;

        panel.hidden =
          !allowed &&
          collection === null &&
          !storageUnavailable &&
          !busy &&
          !removed &&
          !error.textContent;
        choose.setAttribute("aria-disabled", String(busy || !allowed || !capability.enabled));
        approve.setAttribute(
          "aria-disabled",
          String(busy || !allowed || !capability.enabled || !matching || approved),
        );

        const feedback = storageUnavailable
          ? "Couldn’t access this browser’s photo storage."
          : busy
            ? "Updating private photos…"
            : removed
              ? "Private photos were removed from this browser."
              : !allowed
                ? "Private playback is unavailable. You can remove local photos here."
                : !capability.enabled
                  ? "Save the slideshow as enabled before choosing or approving photos."
                  : approved
                    ? "Private playback is approved for the current screensaver settings."
                    : matching
                      ? "Photos are stored here. Approve playback to display them with the current settings."
                      : "Choose photos to use on this display.";

        if (status.textContent !== feedback) status.textContent = feedback;
      };

      panel.append(heading, description, actions, status, error);
      document.body.append(input);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          operations.invalidate();
          input.value = "";
          input.remove();
          panel.replaceChildren();
          panel.hidden = true;
        }),
      );

      const access = yield* observePrivatePhotos(panel, id, true, (next) => {
        state = next;
        render();
      });

      if (access === null) return;

      const run = (operation: (signal: AbortSignal) => Promise<void>, failure: string) => {
        const signal = AbortSignal.any([operations.start(), access.signal]);
        busy = true;
        removed = false;
        error.textContent = "";
        render();

        void operation(signal)
          .then(() => {
            if (!signal.aborted) access.notifyChange();
          })
          .catch(() => {
            if (!signal.aborted) error.textContent = failure;
          })
          .finally(() => {
            if (!signal.aborted) {
              busy = false;
              void access.refresh();
            }
          });
      };

      const authorize = async (version: number, signal: AbortSignal) => {
        const capability = await access.refresh();
        signal.throwIfAborted();

        if (id === null || !allowsPrivatePhotos(capability, id, version)) {
          throw new Error("Private playback permission changed");
        }

        return id;
      };

      const options = { signal: access.signal };

      choose.addEventListener(
        "click",
        (event) => {
          const capability = access.current();

          if (
            !event.isTrusted ||
            busy ||
            id === null ||
            capability?.enabled !== true ||
            !capability.privatePhotosAllowed
          )
            return;

          pickerVersion = capability.version;
          input.click();
        },
        options,
      );

      input.addEventListener(
        "change",
        (event) => {
          const version = pickerVersion;
          pickerVersion = undefined;

          const files =
            event.isTrusted && input.files !== null && input.files.length <= photoLimit
              ? Array.from(input.files)
              : [];

          input.value = "";

          if (version === undefined || busy || !event.isTrusted) return;

          run(async (signal) => {
            await authorize(version, signal);
            const photos = await preparePhotos(document, files, signal);
            const displayId = await authorize(version, signal);
            await replacePhotos(signal, displayId, photos, () =>
              allowsPrivatePhotos(access.current(), displayId, version),
            );
          }, "Couldn’t save these photos. Choose up to six JPEGs within the size limits, and check that private playback is allowed.");
        },
        options,
      );

      approve.addEventListener(
        "click",
        (event) => {
          const { collection } = state;
          const capability = access.current();

          if (
            !event.isTrusted ||
            busy ||
            id === null ||
            collection?.displayId !== id ||
            capability === null ||
            collection.approvedVersion === capability.version ||
            !allowsPrivatePhotos(capability, id, capability.version)
          )
            return;

          run(async (signal) => {
            const displayId = await authorize(capability.version, signal);

            const saved = await setPhotoApproval(signal, collection, capability.version, () =>
              allowsPrivatePhotos(access.current(), displayId, capability.version),
            );

            if (!saved) throw new Error("Private selection changed");
          }, "Couldn’t approve private playback. Review the current settings and try again.");
        },
        options,
      );

      remove.addEventListener(
        "click",
        (event) => {
          if (!event.isTrusted) return;

          pickerVersion = undefined;
          input.value = "";
          run(async (signal) => {
            await removePhotos(signal);

            if (!signal.aborted) removed = true;
          }, "Couldn’t remove photos from browser storage. Try again or clear this site’s browser data.");
        },
        options,
      );
    }).pipe(Effect.as(Component.noop)),
);

export const PrivatePhotoSettings = Html.component({
  name: "PrivatePhotoSettings",
  props: Schema.Struct({ id: Schema.NullOr(DisplayId) }),
  model: Schema.Void,
  message: Schema.Never,
  restore: false,
}).make({
  init: () => undefined,
  update: {},
  view: (h) =>
    h.section
      .class("settings-panel display-settings private-photo-settings")
      .attrs({ hidden: "", "aria-label": "Private photos on this browser" })
      .onMount(ManagePrivatePhotos({ id: h.props.id })),
});
