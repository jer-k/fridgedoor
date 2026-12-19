import { DisplayId } from "@fridgedoor/domain/displays";
import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { Html } from "effect/ui/html";
import {
  allowsPrivatePhotos,
  notifyPrivatePhotoChange,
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
      let picker: { readonly version: number; readonly revision: string | null } | undefined;
      let removing = false;
      let removed = false;

      let state: PhotoAccess = {
        capability: null,
        storage: null,
        storageUnavailable: false,
        checking: false,
      };

      const render = () => {
        const { capability, storage, storageUnavailable, checking } = state;
        const local = storage?.collection ?? null;
        const collection = local === "invalid" ? null : local;
        const allowed = capability?.privatePhotosAllowed === true;
        const matching = collection !== null && collection.displayId === id;
        const approved = allowed && matching && collection.approvedVersion === capability.version;

        panel.hidden =
          !allowed &&
          local === null &&
          picker === undefined &&
          !busy &&
          !removed &&
          !error.textContent;
        const blocked = busy || checking || storageUnavailable || !allowed || !capability.enabled;
        actions.hidden = !allowed && local === null && picker === undefined && !busy;
        choose.setAttribute("aria-disabled", String(blocked));
        approve.setAttribute("aria-disabled", String(blocked || !matching || approved));
        remove.setAttribute("aria-disabled", String(removing));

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

        const message =
          checking && !busy && !removed && !allowed && collection !== null
            ? "Checking playback permission. You can remove local photos here."
            : feedback;

        if (status.textContent !== message) status.textContent = message;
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

      const run = (
        operation: (signal: AbortSignal) => Promise<void>,
        failure: string,
        removeLocal = false,
      ) => {
        const signal = AbortSignal.any([operations.start(), access.signal]);
        busy = true;
        removing = removeLocal;
        removed = false;
        error.textContent = "";
        render();

        void operation(signal)
          .then(() => {
            notifyPrivatePhotoChange();

            if (!signal.aborted) removed = removeLocal;
          })
          .catch(() => {
            if (!signal.aborted) error.textContent = failure;
          })
          .finally(() => {
            if (!signal.aborted) {
              busy = false;
              removing = false;
              access.refresh();
            }
          });
      };

      const waitForPermission = async (version: number, signal: AbortSignal) => {
        do {
          await access.wait(signal);
        } while (access.checking());

        if (id === null || !allowsPrivatePhotos(access.current(), id, version)) {
          throw new Error("Private playback permission changed");
        }

        return id;
      };

      const writeAuthorized = async (
        version: number,
        signal: AbortSignal,
        write: (displayId: string, signal: AbortSignal, allowed: () => boolean) => Promise<boolean>,
      ) => {
        const bounded = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
        access.refresh();
        let retry: boolean;

        do {
          retry = false;
          const displayId = await waitForPermission(version, bounded);

          const saved = await write(displayId, bounded, () => {
            retry = access.checking();

            return !bounded.aborted && allowsPrivatePhotos(access.current(), displayId, version);
          });

          if (saved) return;
        } while (retry);

        throw new Error("Private selection or permission changed");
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
            state.storage === null ||
            capability?.enabled !== true ||
            !capability.privatePhotosAllowed
          )
            return;

          picker = { version: capability.version, revision: state.storage.revision };
          input.click();
        },
        options,
      );

      input.addEventListener(
        "cancel",
        () => {
          picker = undefined;
          input.value = "";
          render();
        },
        options,
      );

      input.addEventListener(
        "change",
        (event) => {
          const selection = picker;
          picker = undefined;

          const count = input.files?.length ?? 0;

          const files =
            event.isTrusted && input.files !== null && input.files.length <= photoLimit
              ? Array.from(input.files)
              : [];

          input.value = "";

          if (selection === undefined || busy || !event.isTrusted || count === 0) {
            render();

            return;
          }

          run(async (signal) => {
            const { version, revision } = selection;
            access.refresh();
            await waitForPermission(
              version,
              AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
            );
            const photos = await preparePhotos(document, files, signal);
            await writeAuthorized(version, signal, (displayId, bounded, allowed) =>
              replacePhotos(bounded, displayId, photos, revision, allowed),
            );
          }, "Couldn’t save these photos. Choose up to six JPEGs within the size limits, and check that private playback is allowed.");
        },
        options,
      );

      const approvalTarget = () => {
        const collection = state.storage?.collection;
        const capability = access.current();

        if (
          busy ||
          access.checking() ||
          id === null ||
          collection === "invalid" ||
          collection?.displayId !== id ||
          capability === null ||
          collection.approvedVersion === capability.version ||
          !allowsPrivatePhotos(capability, id, capability.version)
        )
          return null;

        return { selection: collection.selection, version: capability.version };
      };

      type ApprovalTarget = ReturnType<typeof approvalTarget>;

      let pointer: ApprovalTarget = null;
      let space: ApprovalTarget = null;

      const sameTarget = (start: ApprovalTarget, end: ApprovalTarget) => {
        if (start === null && end === null) return false;

        if (
          start !== null &&
          end !== null &&
          start.selection === end.selection &&
          start.version === end.version
        )
          return true;

        error.textContent = "Review the photos and settings, then approve playback again.";

        return false;
      };

      approve.addEventListener(
        "pointerdown",
        (event) => {
          if (event.isPrimary && event.isTrusted) pointer = approvalTarget();
        },
        options,
      );
      approve.addEventListener(
        "pointercancel",
        () => {
          pointer = null;
        },
        options,
      );
      approve.addEventListener(
        "keydown",
        (event) => {
          if (event.key !== " " && event.key !== "Enter") return;

          if (event.repeat || !event.isTrusted) {
            event.preventDefault();

            return;
          }

          const target = approvalTarget();

          if (event.key === " ") space = target;

          if (target === null) event.preventDefault();
        },
        options,
      );
      approve.addEventListener(
        "keyup",
        (event) => {
          if (event.key !== " ") return;

          if (!sameTarget(space, approvalTarget())) event.preventDefault();
          space = null;
        },
        options,
      );

      approve.addEventListener(
        "click",
        (event) => {
          if (!event.isTrusted) return;
          const target = approvalTarget();

          if (event.detail !== 0) {
            const start = pointer;
            pointer = null;

            if (!sameTarget(start, target)) return;
          }

          if (target === null) return;

          run(async (signal) => {
            await writeAuthorized(target.version, signal, (_, bounded, allowed) => {
              const latest = state.storage?.collection;

              return latest && latest !== "invalid" && latest.selection === target.selection
                ? setPhotoApproval(bounded, latest, target.version, allowed)
                : Promise.resolve(false);
            });
          }, "Couldn’t approve private playback. Review the current settings and try again.");
        },
        options,
      );

      remove.addEventListener(
        "click",
        (event) => {
          if (!event.isTrusted || removing) return;

          picker = undefined;
          input.value = "";
          run(
            () => removePhotos(AbortSignal.timeout(5000)),
            "Couldn’t remove photos from browser storage. Try again or clear this site’s browser data.",
            true,
          );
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
