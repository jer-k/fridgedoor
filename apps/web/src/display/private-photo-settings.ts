import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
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

/** What the card shows. The mount that guards the photos reports it. */
const Shown = Schema.Struct({
  hidden: Schema.Boolean,
  actions: Schema.Boolean,
  status: Schema.String,
  error: Schema.String,
  chooseDisabled: Schema.Boolean,
  approveDisabled: Schema.Boolean,
  running: Schema.NullOr(Schema.Literals(["choose", "approve", "remove"])),
});

const Message = UiSchema.TaggedEnum({ ReportedPhotos: Shown.fields });

type Action = NonNullable<typeof Shown.Type.running>;

/** A press counts only on the button itself, never on the space around it. */
const onButton = (event: Event) =>
  event.target instanceof Element && event.target.closest("button") !== null;

/**
 * Guards who can change or approve private photos. The listeners sit on the
 * wrappers around the buttons and read the latest photos and permission, not
 * what the card last drew.
 */
const ManagePrivatePhotos = Mount.makeStream(
  "PrivatePhotoSettings",
  { args: { id: Schema.NullOr(DisplayId) } },
  (panel: HTMLElement, { id }) =>
    Stream.callback<typeof Message.Type>((queue) =>
      Effect.gen(function* () {
        const document = panel.ownerDocument;
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/jpeg,.jpg,.jpeg";
        input.multiple = true;
        input.hidden = true;

        const wrapper = (action: Action) => {
          const element = panel.querySelector<HTMLElement>(
            `[data-private-photo-action="${action}"]`,
          );

          if (element === null) throw new Error("Private photo button is missing");

          return element;
        };

        const choose = wrapper("choose");
        const approve = wrapper("approve");
        const remove = wrapper("remove");

        const operations = privatePhotoRequests();
        let running: Action | null = null;
        let failure = "";
        let picker: { readonly version: number; readonly revision: string | null } | undefined;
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

          const busy = running !== null;
          const blocked = busy || checking || storageUnavailable || !allowed || !capability.enabled;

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

          Queue.offerUnsafe(
            queue,
            Message.ReportedPhotos({
              hidden:
                !allowed && local === null && picker === undefined && !busy && !removed && !failure,
              actions: allowed || local !== null || picker !== undefined || busy,
              status:
                checking && !busy && !removed && !allowed && collection !== null
                  ? "Checking playback permission. You can remove local photos here."
                  : feedback,
              error: failure,
              chooseDisabled: blocked,
              approveDisabled: blocked || !matching || approved,
              running,
            }),
          );
        };

        document.body.append(input);
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            operations.invalidate();
            input.value = "";
            input.remove();
          }),
        );

        const access = yield* observePrivatePhotos(panel, id, true, (next) => {
          state = next;
          render();
        });

        if (access === null) return;

        const run = (
          action: Action,
          operation: (signal: AbortSignal) => Promise<void>,
          problem: string,
        ) => {
          const signal = AbortSignal.any([operations.start(), access.signal]);
          running = action;
          removed = false;
          failure = "";
          render();

          void operation(signal)
            .then(() => {
              notifyPrivatePhotoChange();

              if (!signal.aborted) removed = action === "remove";
            })
            .catch(() => {
              if (!signal.aborted) failure = problem;
            })
            .finally(() => {
              if (!signal.aborted) {
                running = null;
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
          write: (
            displayId: string,
            signal: AbortSignal,
            allowed: () => boolean,
          ) => Promise<boolean>,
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
              !onButton(event) ||
              running !== null ||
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

            if (selection === undefined || running !== null || !event.isTrusted || count === 0) {
              render();

              return;
            }

            run(
              "choose",
              async (signal) => {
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
              },
              "Couldn’t save these photos. Choose up to six JPEGs within the size limits, and check that private playback is allowed.",
            );
          },
          options,
        );

        const approvalTarget = () => {
          const collection = state.storage?.collection;
          const capability = access.current();

          if (
            running !== null ||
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

          failure = "Review the photos and settings, then approve playback again.";
          render();

          return false;
        };

        approve.addEventListener(
          "pointerdown",
          (event) => {
            if (event.isPrimary && event.isTrusted && onButton(event)) pointer = approvalTarget();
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
            if ((event.key !== " " && event.key !== "Enter") || !onButton(event)) return;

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
            if (event.key !== " " || !onButton(event)) return;

            if (!sameTarget(space, approvalTarget())) event.preventDefault();
            space = null;
          },
          options,
        );

        approve.addEventListener(
          "click",
          (event) => {
            if (!event.isTrusted || !onButton(event)) return;
            const target = approvalTarget();

            if (event.detail !== 0) {
              const start = pointer;
              pointer = null;

              if (!sameTarget(start, target)) return;
            }

            if (target === null) return;

            run(
              "approve",
              async (signal) => {
                await writeAuthorized(target.version, signal, (_, bounded, allowed) => {
                  const latest = state.storage?.collection;

                  return latest && latest !== "invalid" && latest.selection === target.selection
                    ? setPhotoApproval(bounded, latest, target.version, allowed)
                    : Promise.resolve(false);
                });
              },
              "Couldn’t approve private playback. Review the current settings and try again.",
            );
          },
          options,
        );

        remove.addEventListener(
          "click",
          (event) => {
            if (!event.isTrusted || !onButton(event) || running === "remove") return;

            picker = undefined;
            input.value = "";
            run(
              "remove",
              () => removePhotos(AbortSignal.timeout(5000)),
              "Couldn’t remove photos from browser storage. Try again or clear this site’s browser data.",
            );
          },
          options,
        );
      }),
    ),
);

export const PrivatePhotoSettings = Html.component({
  name: "PrivatePhotoSettings",
  props: Schema.Struct({ id: Schema.NullOr(DisplayId) }),
  model: Shown,
  message: Message,
  restore: false,
}).make({
  init: () => ({
    hidden: true,
    actions: false,
    status: "",
    error: "",
    chooseDisabled: true,
    approveDisabled: true,
    running: null,
  }),
  update: {
    ReportedPhotos: (
      $,
      { hidden, actions, status, error, chooseDisabled, approveDisabled, running },
    ) => $.evolve({ hidden, actions, status, error, chooseDisabled, approveDisabled, running }),
  },
  view: (h, shown) => {
    const { running } = shown;

    const chooseButton = Button(h, {
      key: "choose",
      label: "Choose private photos",
      pending: running === "choose",
      disabled: shown.chooseDisabled,
    });

    const approveButton = Button(h, {
      key: "approve",
      label: "Approve playback on this browser",
      pending: running === "approve",
      disabled: shown.approveDisabled,
    });

    const removeButton = Button(h, {
      key: "remove",
      label: "Remove private photos from this browser",
      pending: running === "remove",
    });

    const errorAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: shown.error === "" ? undefined : shown.error,
    });

    const slot = (action: Action, button: typeof chooseButton) =>
      h.div.attr("data-private-photo-action", action).children(button);

    return h.div
      .class("settings-card private-photo-settings")
      .attr("hidden", shown.hidden ? "" : undefined)
      .onMount(ManagePrivatePhotos({ id: h.props.id }))
      .children(
        Card(h, {
          title: "Private photos on this browser",
          children: [
            h.p
              .class("settings-card-note")
              .children(
                "Your server operator must allow private photos. Choose up to six JPEGs (12 MiB each), then approve playback in this browser. Only resized copies are stored here.",
              ),
            h.div
              .class("private-photo-actions")
              .attr("hidden", shown.actions ? undefined : "")
              .children(
                slot("choose", chooseButton),
                slot("approve", approveButton),
                slot("remove", removeButton),
              ),
            h.p.class("settings-card-note").attr("role", "status").children(shown.status),
            errorAlert,
          ],
        }),
      );
  },
});
