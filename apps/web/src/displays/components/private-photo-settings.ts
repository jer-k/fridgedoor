import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Effect, Queue, Schema, Stream } from "effect";
import { Component, Mount, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import {
  allowsPrivatePhotos,
  notifyPrivatePhotoChange,
  observePrivatePhotos,
  privatePhotoRequests,
  type PhotoAccess,
} from "../services/private-photo-access.ts";
import { photoLimit, preparePhotos } from "../services/private-photo-images.ts";
import {
  photoCount,
  removePhotos,
  replacePhotos,
  setPhotoApproval,
} from "../services/private-photo-store.ts";
import "./private-photo-settings.css";

const playbackButton = Html.ref("PrivatePhotoPlayback", "button");

const choosePhotos = Html.ref("PrivatePhotoChoose", "button");

const Shown = Schema.Struct({
  hidden: Schema.Boolean,
  actions: Schema.Boolean,
  status: Schema.String,
  error: Schema.String,
  chooseDisabled: Schema.Boolean,
  approveDisabled: Schema.Boolean,
  checkingApproval: Schema.Boolean,
  folderSupported: Schema.Boolean,
  review: Schema.Boolean,
  replacing: Schema.Boolean,
  running: Schema.NullOr(Schema.Literals(["folder", "choose", "save", "approve", "remove"])),
});

const Message = UiSchema.TaggedEnum({ ReportedPhotos: Shown.fields });

type Action = NonNullable<typeof Shown.Type.running>;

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

        const directory = document.createElement("input");
        const folderSupported = "webkitdirectory" in directory;
        directory.type = "file";
        directory.multiple = true;

        if (folderSupported) directory.webkitdirectory = true;
        directory.hidden = true;

        const wrapper = (action: Action | "cancel" | "previews") => {
          const element = panel.querySelector<HTMLElement>(
            `[data-private-photo-action="${action}"]`,
          );

          if (element === null) throw new Error("Private photo button is missing");

          return element;
        };

        const previews = wrapper("previews");
        const save = wrapper("save");
        const cancel = wrapper("cancel");
        const approve = wrapper("approve");
        const remove = wrapper("remove");

        const operations = privatePhotoRequests();
        let running: Action | null = null;

        type Failure = { readonly message: string; readonly importHelp?: string };

        let failure: Failure | undefined;

        type Selection = { readonly version: number; readonly revision: string | null };

        let picker: (Selection & { readonly input: HTMLInputElement }) | undefined;
        let preparing: Selection | undefined;
        let staged: (Selection & { readonly photos: readonly ArrayBuffer[] }) | undefined;
        let progress = "";

        const discard = () => {
          preparing = undefined;
          staged = undefined;
          previews.replaceChildren();
        };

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
            : running === "folder" || running === "choose"
              ? progress
              : busy
                ? "Updating private photos…"
                : staged !== undefined
                  ? `Review your selection (${staged.photos.length}). Saving replaces any saved photos. Approve playback separately.`
                  : removed
                    ? "Private photos were removed from this browser."
                    : !allowed
                      ? "Private playback is unavailable. You can remove local photos here."
                      : !capability.enabled
                        ? "Save the slideshow as enabled before choosing or approving photos."
                        : approved
                          ? `Private playback is approved for the current screensaver settings. Photos saved here (${photoCount(collection)}).`
                          : matching
                            ? `Photos saved here (${photoCount(collection)}). Approve playback to display them with the current settings.`
                            : "Only resized copies are saved in this browser.";

          Queue.offerUnsafe(
            queue,
            Message.ReportedPhotos({
              hidden:
                !allowed && local === null && picker === undefined && !busy && !removed && !failure,
              actions: allowed || local !== null || picker !== undefined || busy,
              status:
                failure?.importHelp !== undefined
                  ? failure.importHelp + " " + feedback
                  : checking && !busy && !removed && !allowed && collection !== null
                    ? "Checking playback permission. You can remove local photos here."
                    : feedback,
              error: failure?.message ?? "",
              folderSupported,
              review: staged !== undefined,
              replacing: local !== null,
              chooseDisabled: blocked,
              checkingApproval: checking && approve.contains(document.activeElement),
              approveDisabled: blocked || staged !== undefined || !matching || approved,
              running,
            }),
          );
        };

        document.body.append(input, directory);
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            operations.invalidate();
            input.value = "";
            input.remove();
            directory.value = "";
            directory.remove();
            discard();
          }),
        );

        const access = yield* observePrivatePhotos(panel, id, true, (next) => {
          state = next;

          const pending = staged ?? preparing;

          if (
            pending !== undefined &&
            (document.visibilityState !== "visible" ||
              (!next.checking &&
                (id === null ||
                  !allowsPrivatePhotos(next.capability, id, pending.version) ||
                  next.storage?.revision !== pending.revision)))
          ) {
            operations.invalidate();
            running = null;
            discard();
            failure = {
              message: "No new copy.",
              importHelp:
                "Couldn’t save these photos. Check the selection and access, then try again.",
            };
          }

          render();
        });

        if (access === null) return;

        const run = (
          action: Action,
          operation: (signal: AbortSignal) => Promise<void>,
          problem: Failure,
        ) => {
          const signal = AbortSignal.any([operations.start(), access.signal]);
          running = action;
          removed = false;
          failure = undefined;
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

        const prepare = async (
          selection: Selection,
          files: readonly File[],
          signal: AbortSignal,
        ) => {
          const { version, revision } = selection;

          const check = async () => {
            access.refresh();
            await waitForPermission(
              version,
              AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
            );

            if (state.storage?.revision !== revision) throw new Error("Selection changed");
          };

          await check();

          const prepared = await preparePhotos(document, files, signal, (count) => {
            progress = `Preparing photo ${count} of ${files.length}…`;
            render();
          });

          await check();
          signal.throwIfAborted();
          preparing = undefined;
          staged = { version, revision, photos: prepared.photos };
          previews.replaceChildren(...prepared.previews);
          previews.scrollTop = 0;
        };

        const attachPicker = (action: "choose" | "folder", source: HTMLInputElement) => {
          wrapper(action).addEventListener(
            "click",
            (event) => {
              const capability = access.current();

              if (
                !event.isTrusted ||
                !onButton(event) ||
                running !== null ||
                staged !== undefined ||
                id === null ||
                state.storage === null ||
                capability?.enabled !== true ||
                !capability.privatePhotosAllowed ||
                (action === "folder" && !folderSupported)
              )
                return;

              picker = {
                version: capability.version,
                revision: state.storage.revision,
                input: source,
              };
              source.click();
            },
            options,
          );

          source.addEventListener(
            "cancel",
            () => {
              if (picker?.input === source) picker = undefined;
              source.value = "";
              render();
            },
            options,
          );

          source.addEventListener(
            "change",
            (event) => {
              const selection = picker;
              picker = undefined;

              const count = source.files?.length ?? 0;

              const files =
                event.isTrusted && source.files !== null && count <= photoLimit
                  ? Array.from(source.files)
                  : [];

              source.value = "";

              if (
                selection?.input !== source ||
                running !== null ||
                staged !== undefined ||
                !event.isTrusted ||
                count === 0
              ) {
                render();

                return;
              }

              if (
                count > photoLimit ||
                (action === "folder" &&
                  files.some((file) => file.webkitRelativePath.split("/").length !== 2))
              ) {
                failure = {
                  message: "No new copy.",
                  importHelp:
                    count > photoLimit
                      ? `Choose up to ${photoLimit} JPEGs at once.`
                      : "Use one folder with no nested folders.",
                };
                render();

                return;
              }

              const signal = AbortSignal.any([operations.start(), access.signal]);
              preparing = selection;
              running = action;
              progress = `Preparing ${count} photos…`;
              failure = undefined;
              removed = false;
              render();

              void prepare(selection, files, signal)
                .catch(() => {
                  if (signal.aborted) return;
                  discard();
                  failure = {
                    message: "No new copy.",
                    importHelp:
                      "Export HEIC and other formats as JPEG. Check size limits and try again.",
                  };
                })
                .finally(() => {
                  if (signal.aborted) return;
                  running = null;
                  render();
                });
            },
            options,
          );
        };

        attachPicker("choose", input);
        attachPicker("folder", directory);

        const cancelImport = () => {
          if (running !== "choose" && running !== "folder" && staged === undefined) return;

          operations.invalidate();
          running = null;
          discard();
          render();
        };

        document.addEventListener(
          "visibilitychange",
          () => {
            if (document.visibilityState !== "visible") cancelImport();
          },
          options,
        );

        cancel.addEventListener(
          "click",
          (event) => {
            if (!event.isTrusted || !onButton(event)) return;
            cancelImport();
          },
          options,
        );

        save.addEventListener(
          "click",
          (event) => {
            const selection = staged;

            if (
              !event.isTrusted ||
              !onButton(event) ||
              selection === undefined ||
              running !== null ||
              id === null ||
              !allowsPrivatePhotos(access.current(), id, selection.version)
            )
              return;

            discard();
            run(
              "save",
              async (signal) => {
                await writeAuthorized(selection.version, signal, (displayId, bounded, allowed) =>
                  replacePhotos(bounded, displayId, selection.photos, selection.revision, allowed),
                );
              },
              {
                message: "No new copy.",
                importHelp: "Check browser storage and access, then try again.",
              },
            );
          },
          options,
        );

        const approvalTarget = () => {
          const collection = state.storage?.collection;
          const capability = access.current();

          if (
            running !== null ||
            staged !== undefined ||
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

          failure = { message: "Review the photos and settings, then approve playback again." };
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
              {
                message:
                  "Couldn’t approve private playback. Review the current settings and try again.",
              },
            );
          },
          options,
        );

        remove.addEventListener(
          "click",
          (event) => {
            if (!event.isTrusted || !onButton(event) || running === "remove") return;

            picker = undefined;
            discard();
            directory.value = "";
            input.value = "";
            run("remove", () => removePhotos(AbortSignal.timeout(5000)), {
              message:
                "Couldn’t remove photos from browser storage. Try again or clear this site’s browser data.",
            });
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
    checkingApproval: false,
    folderSupported: false,
    review: false,
    replacing: false,
    running: null,
  }),
  update: {
    ReportedPhotos: ($, { _tag, ...shown }) => {
      const step = $.evolve(shown);

      if (!$.model.review || shown.review) return step;

      if (shown.running === "save")
        return step.run(HtmlCommand.focus(playbackButton, () => Component.noop));

      return shown.chooseDisabled
        ? step
        : step.run(HtmlCommand.focus(choosePhotos, () => Component.noop));
    },
  },
  view: (h, shown) => {
    const { running } = shown;

    const chooseButton = Button(h, {
      key: "choose",
      ref: choosePhotos,
      label: "Choose private photos",
      pending: running === "choose",
      disabled: shown.chooseDisabled || shown.review,
    });

    const approveButton = Button(h, {
      key: "approve",
      ref: playbackButton,
      label: "Approve playback",
      accessibleLabel: "Approve playback on this browser",
      pending: running === "approve" || running === "save" || shown.checkingApproval,
      disabled: shown.approveDisabled,
    });

    const removeButton = Button(h, {
      key: "remove",
      label: "Remove private photos",
      accessibleLabel: "Remove private photos from this browser",
      pending: running === "remove",
    });

    const errorAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: shown.error === "" ? undefined : shown.error,
    });

    const slot = (action: Action | "cancel", button: typeof chooseButton, visible = true) =>
      h.div
        .attr("data-private-photo-action", action)
        .attr("hidden", visible ? undefined : "")
        .children(button);

    const importing = shown.review || running === "folder" || running === "choose";

    const preview = h.div
      .class("private-photo-previews")
      .attrs({
        "data-private-photo-action": "previews",
        tabindex: "0",
        role: "group",
        "aria-label": "Review selected photos",
      })
      .attr("hidden", shown.review ? undefined : "");

    const sources = Row(h, {
      justify: "end",
      gap: "small",
      children: [
        slot(
          "folder",
          Button(h, {
            label: "Choose album folder",
            disabled: shown.chooseDisabled || shown.review,
            pending: running === "folder",
          }),
          shown.folderSupported,
        ),
        slot("choose", chooseButton),
      ],
    });

    const review = Row(h, {
      justify: "end",
      gap: "small",
      children: [
        slot("cancel", Button(h, { label: "Cancel", accessibleLabel: "Cancel import" }), importing),
        slot(
          "save",
          Button(h, {
            label: shown.replacing ? "Replace" : "Save",
            accessibleLabel: shown.replacing ? "Replace saved photos" : "Save photos here",
            variant: "primary",
            pending: running === "save",
            disabled: shown.chooseDisabled,
          }),
          shown.review || running === "save",
        ),
      ],
    });

    const playback = Row(h, {
      justify: "end",
      gap: "small",
      children: [slot("approve", approveButton), slot("remove", removeButton)],
    });

    return h.div
      .attr("hidden", shown.hidden ? "" : undefined)
      .onMount(ManagePrivatePhotos({ id: h.props.id }))
      .children(
        Card(h, {
          title: "Private photos on this browser",
          headingLevel: 3,
          children: [
            Text(h, {
              tone: "muted",
              children: [
                shown.folderSupported
                  ? "Export a Google Photos or iCloud Photos album to one folder of JPEGs. Unzip it first. No subfolders."
                  : "No folder picker here. Choose the JPEGs from an exported Google Photos or iCloud Photos album.",
              ],
            }),
            Text(h, {
              tone: "muted",
              children: [
                `One-time copy in this browser only. No sync. Your device controls available sources. Up to ${photoLimit} JPEGs, 12 MiB and 24 MP each, 64 MiB total after resizing.`,
              ],
            }),
            Text(h, { element: h.p.attr("role", "status"), children: [shown.status] }),
            errorAlert,
            h.div.attr("hidden", shown.actions ? undefined : "").children(
              Stack(h, {
                children: [
                  sources,
                  preview,
                  h.div
                    .attr("hidden", importing || running === "save" ? undefined : "")
                    .children(review),
                  playback,
                ],
              }),
            ),
          ],
        }),
      );
  },
});
