import { NamedDisplay } from "@fridgedoor/domain/display-pairing";
import { PhotoLibrary, PhotoChange } from "@fridgedoor/domain/photos";
import { Effect, Layer, Predicate, Queue, Redacted, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Input } from "#components/ui/input";
import { Field } from "#components/ui/field";
import { Checkbox } from "#components/ui/checkbox";
import { HiddenText } from "#components/ui/hidden-text";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Row } from "#components/ui/row";
import { Grid } from "#components/ui/grid";
import { Heading } from "#components/ui/heading";
import { check } from "#components/ui/icons/check";
import { plus } from "#components/ui/icons/plus";
import { chevronLeft } from "#components/ui/icons/chevron-left";
import { chevronRight } from "#components/ui/icons/chevron-right";
import { KeepPanelFocus } from "../components/keep-panel-focus.ts";
import { guardConfirmationPress } from "../components/confirmation-press.ts";
import { NamedDisplaysApi, PhotoLibraryApi } from "../services/api.ts";
import { ChooseFiles, files, prepareUpload, ShowThumbnail } from "./library-files.ts";
import { chevronDown } from "../components/ui/icons/chevron-down.ts";
import { chevronUp } from "../components/ui/icons/chevron-up.ts";
import { refreshCw } from "../components/ui/icons/refresh-cw.ts";
import "./library-admin.css";

const snapshot = Schema.Redacted(
  Schema.Struct({ library: PhotoLibrary, displays: Schema.Array(NamedDisplay) }),
);

const text = Schema.Redacted(Schema.String);

const pending = Schema.Redacted(Schema.Struct({ change: PhotoChange, question: Schema.String }));

const empty = Redacted.make("");

const Model = Schema.Struct({
  phase: Schema.Literals(["closed", "reading", "ready", "writing", "uploading", "failed"]),
  data: Schema.NullOr(snapshot),
  selected: Schema.String,
  name: text,
  shuffle: Schema.Boolean,
  page: Schema.Natural,
  pending: Schema.NullOr(pending),
  updatingPhoto: Schema.NullOr(text),
  code: Schema.NullOr(text),
  batch: Schema.NullOr(files),
  sent: Schema.Natural,
  problems: Schema.Array(Schema.String),
  feedback: Schema.String,
});

type Model = typeof Model.Type;

const Message = UiSchema.TaggedEnum({
  RequestedLibrary: {},
  ClosedLibrary: {},
  ReadLibrary: { data: snapshot },
  FailedLibrary: { feedback: Schema.String },
  SelectedAlbum: { id: Schema.String },
  ChangedName: { name: text },
  ChangedShuffle: { shuffle: Schema.Boolean },
  RequestedChange: { pending },
  CancelledChange: {},
  ConfirmedChange: {},
  IgnoredPress: {},
  SavedChange: { code: Schema.NullOr(text) },
  ChangedPage: { page: Schema.Natural },
  SelectedFiles: { files },
  FinishedFile: { revision: Schema.Natural, error: Schema.String, stop: Schema.Boolean },
  FailedThumbnail: {},
});

type H = Html.H<typeof Message.Type>;

const guard = Mount.makeStream("GuardPhotoAction", {}, (root: HTMLElement) =>
  Stream.callback<typeof Message.Type>((queue) =>
    Effect.callback<never>((_, signal) => {
      guardConfirmationPress(
        root,
        performance.now() + 500,
        () => Queue.offerUnsafe(queue, Message.IgnoredPress()),
        signal,
      );
    }),
  ),
);

class ReadLibrary extends Command.Service<ReadLibrary>()("photos/ReadLibrary", {
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { photoLibrary } = yield* PhotoLibraryApi;
      const { namedDisplays } = yield* NamedDisplaysApi;

      return () =>
        Effect.all({
          library: photoLibrary.library({ payload: {} }),
          displays: namedDisplays.list(),
        }).pipe(
          Effect.timeout("10 seconds"),
          Effect.match({
            onSuccess: (result) => Message.ReadLibrary({ data: Redacted.make(result) }),
            onFailure: () =>
              Message.FailedLibrary({
                feedback:
                  "Couldn’t open the library. Check your admin access and that household photos are enabled on this server.",
              }),
          }),
        );
    }),
  );
}

class ChangeLibrary extends Command.Service<ChangeLibrary>()("photos/ChangeLibrary", {
  args: { revision: Schema.Natural, pending },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      PhotoLibraryApi,
      ({ photoLibrary }) =>
        ({ revision, pending }) =>
          photoLibrary
            .change({ payload: { revision, change: Redacted.value(pending).change } })
            .pipe(
              Effect.timeout("10 seconds"),
              Effect.match({
                onSuccess: ({ code }) => Message.SavedChange({ code }),
                onFailure: (error) =>
                  Message.FailedLibrary({
                    feedback: Predicate.isTagged(error, "PhotoRejected")
                      ? "The library is full. You can keep up to 32 albums and 200 photos."
                      : "Couldn’t confirm this change. Refresh and check what saved before trying again.",
                  }),
              }),
            ),
    ),
  );
}

const uploadArgs = {
  albumId: Schema.String,
  revision: Schema.Natural,
  file: Schema.Redacted(Schema.instanceOf(File)),
};

class UploadFile extends Command.Service<UploadFile>()("photos/UploadFile", {
  args: uploadArgs,
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(PhotoLibraryApi, ({ photoLibrary }) => ({ file, albumId, revision }) => {
      const failed = (error: string, stop = false) =>
        Message.FinishedFile({ error, stop, revision });

      return Effect.tryPromise({
        try: (signal) => prepareUpload(Redacted.value(file), signal),
        catch: () => "prepare" as const,
      }).pipe(
        Effect.flatMap((jpeg) => photoLibrary.upload({ payload: { jpeg, albumId, revision } })),
        Effect.timeout("25 seconds"),
        Effect.match({
          onSuccess: ({ revision }) => Message.FinishedFile({ revision, error: "", stop: false }),
          onFailure: (error) =>
            error === "prepare"
              ? failed("Export as JPEG, up to 12 MiB and 24 megapixels.")
              : Predicate.isTagged(error, "PhotoRejected")
                ? error.reason === "busy"
                  ? failed("Server busy. Try this photo again.")
                  : error.reason === "capacity"
                    ? failed("Library full.", true)
                    : failed("Couldn’t read this JPEG.")
                : failed("Upload unconfirmed. Check the library before trying again.", true),
        }),
      );
    }),
  );
}

const initial: Model = {
  phase: "closed",
  data: null,
  selected: "",
  name: empty,
  shuffle: false,
  page: 0,
  pending: null,
  updatingPhoto: null,
  code: null,
  batch: null,
  sent: 0,
  problems: [],
  feedback: "",
};

function albumFields(data: typeof snapshot.Type, id: string) {
  const { albums } = Redacted.value(data).library;
  const album = albums.find((a) => a.id === id);

  return {
    selected: album?.id ?? "",
    name: album ? Redacted.make(album.name) : empty,
    shuffle: album?.shuffle ?? false,
    page: 0,
  };
}

const groupSize = 8;

const busy = (model: Model) =>
  model.phase === "reading" || model.phase === "writing" || model.phase === "uploading";

export const LibraryAdminNoDeps = Html.component({
  name: "LibraryAdmin",
  model: Model,
  message: Message,
  restore: false,
}).make({
  init: () => initial,
  update: {
    RequestedLibrary: ($) =>
      busy($.model)
        ? $.model
        : $.evolve({ phase: "reading", pending: null, feedback: "", code: null, problems: [] }).run(
            ReadLibrary.make(),
          ),
    ClosedLibrary: ($) => (busy($.model) ? $.model : initial),
    ReadLibrary: ($, { data }) => {
      const prior = $.model.data && Redacted.value($.model.data).library;

      const added = prior
        ? Redacted.value(data).library.albums.filter(
            (a) => !prior.albums.some((old) => old.id === a.id),
          )
        : [];

      const id =
        $.model.selected === "created"
          ? added.length === 1 && added[0]?.name === Redacted.value($.model.name).trim()
            ? added[0].id
            : ""
          : $.model.selected;

      const last = Math.max(
        0,
        Math.ceil(Redacted.value(data).library.photos.length / groupSize) - 1,
      );

      return $.evolve({
        phase: "ready",
        updatingPhoto: null,
        data,
        ...albumFields(data, id),
        page: Math.min($.model.page, last),
      });
    },
    FailedLibrary: ($, { feedback }) =>
      $.evolve({ phase: "failed", data: null, pending: null, updatingPhoto: null, feedback }),
    SelectedAlbum: ($, { id }) =>
      $.model.phase === "ready" && $.model.data
        ? $.evolve({
            ...initial,
            phase: "ready",
            data: $.model.data,
            ...albumFields($.model.data, id),
          })
        : $.model,
    ChangedName: ($, { name }) => $.evolve({ name }),
    ChangedShuffle: ($, { shuffle }) => $.evolve({ shuffle }),
    RequestedChange: ($, { pending }) => {
      if ($.model.phase !== "ready" || !$.model.data || $.model.pending) return $.model;
      const { change, question } = Redacted.value(pending);

      if (question) return $.evolve({ pending, feedback: "", code: null });

      return $.evolve({
        phase: "writing",
        updatingPhoto:
          change.action === "add" || change.action === "remove"
            ? Redacted.make(change.photoId)
            : null,
        pending: null,
        feedback: "",
        code: null,
        problems: [],
        selected: change.action === "create" ? "created" : $.model.selected,
      }).run(
        ChangeLibrary.make({ pending, revision: Redacted.value($.model.data).library.revision }),
      );
    },
    ConfirmedChange: ($) => {
      const { phase, pending, data } = $.model;

      if (phase !== "ready" || !pending || !data) return $.model;

      return $.evolve({ phase: "writing", problems: [] }).run(
        ChangeLibrary.make({ pending, revision: Redacted.value(data).library.revision }),
      );
    },
    CancelledChange: ($) => $.evolve({ pending: null, feedback: "" }),
    IgnoredPress: ($) => $.evolve({ feedback: "Review the change first, then press Confirm." }),
    SavedChange: ($, { code }) =>
      $.evolve({
        phase: "reading",
        pending: null,
        code,
        feedback: code ? "" : "Change saved.",
      }).run(ReadLibrary.make()),
    ChangedPage: ($, { page }) => $.evolve({ page }),
    FailedThumbnail: ($) =>
      $.evolve({ feedback: "A preview couldn’t load. Refresh before changing that photo." }),
    SelectedFiles: ($, { files }) => {
      const { phase, data, selected, pending } = $.model;

      if (phase !== "ready" || pending || !data || !selected) return $.model;
      const picked = Redacted.value(files);
      const file = picked[0];

      if (!file || picked.length > 200)
        return $.evolve({ feedback: "Choose between 1 and 200 JPEGs." });

      return $.evolve({
        phase: "uploading",
        batch: files,
        problems: [],
        sent: 0,
        code: null,
        feedback: "",
      }).run(
        UploadFile.make({
          albumId: selected,
          file: Redacted.make(file),
          revision: Redacted.value(data).library.revision,
        }),
      );
    },
    FinishedFile: ($, { revision, error, stop }) => {
      const { sent, selected, batch } = $.model;

      if (!batch) return $.model;
      const picked = Redacted.value(batch);
      const index = sent + $.model.problems.length + 1;

      const problems = error
        ? [...$.model.problems, "Photo " + index + " · " + error]
        : $.model.problems;

      const count = sent + (error ? 0 : 1);
      const file = picked[index];

      if (file && !stop)
        return $.evolve({ sent: count, problems }).run(
          UploadFile.make({ albumId: selected, revision, file: Redacted.make(file) }),
        );
      const remaining = picked.length - index;

      return $.evolve({
        phase: "reading",
        sent: count,
        batch: null,
        problems,
        feedback:
          count +
          " of " +
          picked.length +
          " uploaded." +
          (remaining ? " " + remaining + " left to try." : ""),
      }).run(ReadLibrary.make());
    },
  },
  view: (h, model) => {
    const { phase, feedback, pending, problems, code, batch } = model;
    const open = phase !== "closed";
    const data = model.data && Redacted.value(model.data);
    const invite = code ? Redacted.value(code) : "";

    return h.div
      .attr("tabindex", "-1")
      .onMount(
        KeepPanelFocus({
          controls: [phase, model.selected, String(model.page), pending ? "confirm" : ""],
        }),
      )
      .children(
        Card(h, {
          title: "Household photos",
          action: Row(h, {
            gap: "small",
            children: [
              open &&
                Button(h, {
                  iconOnly: true,
                  key: "reload",
                  label: "Refresh library",
                  icon: refreshCw,
                  pending: phase === "reading",
                  disabled: busy(model),
                  keepFocusWhenDisabled: true,
                  onPress: Message.RequestedLibrary(),
                }),
              Button(h, {
                iconOnly: true,
                key: "toggle",
                label: "Manage photos",
                icon: open ? chevronUp : chevronDown,
                variant: "quiet",
                expanded: open,
                disabled: busy(model),
                keepFocusWhenDisabled: true,
                onPress: open ? Message.ClosedLibrary() : Message.RequestedLibrary(),
              }),
            ],
          }),
          children: [
            open &&
              Text(h, {
                tone: "muted",
                children: [
                  "Private display copies on this server. Keep your originals. Only walls you choose and approve can show an album.",
                ],
              }),
            batch || feedback
              ? Text(h, {
                  element: h.p.key("status").attr("role", "status"),
                  tone: "muted",
                  children: [
                    batch
                      ? "Uploading photo " +
                        (model.sent + problems.length + 1) +
                        " of " +
                        Redacted.value(batch).length +
                        "…"
                      : feedback,
                  ],
                })
              : HiddenText(h, { element: h.p.key("status").attr("role", "status"), children: [] }),
            ...problems.map((problem) =>
              Text(h, { element: h.p.key(problem), tone: "warning", children: [problem] }),
            ),
            invite &&
              Stack(h, {
                element: h.div.attr("role", "status"),
                gap: "small",
                children: [
                  Text(h, {
                    children: [
                      "On this display, open Settings → Household album. Enter within 10 minutes.",
                    ],
                  }),
                  h.strong.class("photo-code").children(invite.slice(0, 4) + " " + invite.slice(4)),
                ],
              }),
            pending &&
              Redacted.value(pending).question &&
              Stack(h, {
                element: h.div.key("confirm"),
                children: [
                  Text(h, { children: [Redacted.value(pending).question] }),
                  Row(h, {
                    justify: "between",
                    children: [
                      Button(h, {
                        label: "Cancel",
                        disabled: busy(model),
                        onPress: Message.CancelledChange(),
                      }),
                      h.div.onMount(guard({})).children(
                        Button(h, {
                          label: "Confirm",
                          pending: phase === "writing",
                          onPress: Message.ConfirmedChange(),
                        }),
                      ),
                    ],
                  }),
                ],
              }),
            data && !pending && albumEditor(h, model, data),
          ],
        }),
      );
  },
});

export const LibraryAdmin = LibraryAdminNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(ReadLibrary.layer, ChangeLibrary.layer, UploadFile.layer).pipe(
      Layer.provideMerge([PhotoLibraryApi.layer, NamedDisplaysApi.layer]),
    ),
  ),
);

function albumEditor(
  h: H,
  model: Model,
  data: typeof snapshot.Type extends Redacted.Redacted<infer A> ? A : never,
) {
  const { library, displays } = data;
  const album = library.albums.find((a) => a.id === model.selected);

  const labelFor = (item: PhotoLibrary["albums"][number]) => {
    const peers = library.albums.filter(
      (other) => other.name === item.name && other.id !== item.id,
    );

    if (!peers.length) return item.name;
    let length = 6;

    while (
      length < item.id.length &&
      peers.some((other) => other.id.slice(0, length) === item.id.slice(0, length))
    )
      length++;

    return item.name + " · " + item.id.slice(0, length);
  };

  const disabled = model.phase !== "ready";
  const select = (id: string) => Message.SelectedAlbum({ id });

  const request = (change: PhotoChange, question = "") =>
    Message.RequestedChange({ pending: Redacted.make({ change, question }) });

  const name = Redacted.value(model.name);
  const valid = name.trim().length > 0 && name.trim().length <= 64;
  const start = model.page * groupSize;
  const visible = library.photos.slice(start, start + groupSize);

  const selectedId = h.id("selected-album");
  const heading = (title: string) => Heading(h, { level: 3, size: "subtitle", children: [title] });

  return Stack(h, {
    children: [
      heading("Albums"),
      album && HiddenText(h, { element: h.span.id(selectedId), children: ["Selected album"] }),
      library.albums.length > 0 &&
        Row(h, {
          gap: "small",
          children: [
            ...library.albums.map((a) =>
              Button(h, {
                key: a.id,
                label: labelFor(a) + " (" + a.photos.length + ")",
                disabled,
                icon: a.id === album?.id ? check : undefined,
                describedBy: a.id === album?.id ? selectedId : undefined,
                onPress: select(a.id),
              }),
            ),
            album &&
              Button(h, {
                iconOnly: true,
                icon: plus,
                label: "New album",
                disabled,
                onPress: select(""),
              }),
          ],
        }),
      Field(h, {
        key: "name",
        label: "Album name",
        disabled,
        control: (field) =>
          Input(h, {
            field,
            value: name,
            onInput: (value) => Message.ChangedName({ name: Redacted.make(value) }),
          }),
      }),
      album &&
        Field(h, {
          key: "order",
          label: "Shuffle photos",
          kind: "checkbox",
          disabled,
          control: (field) =>
            Checkbox(h, {
              field,
              checked: model.shuffle,
              onToggle: (shuffle) => Message.ChangedShuffle({ shuffle }),
            }),
        }),
      Row(h, {
        justify: "end",
        gap: "small",
        children: [
          album &&
            Button(h, {
              label: "Delete album",
              variant: "danger",
              disabled,
              onPress: request(
                { action: "deleteAlbum", albumId: album.id },
                "Delete " +
                  labelFor(album) +
                  " and stop it on every wall? Photos stay in the library.",
              ),
            }),
          Button(h, {
            label: album ? "Save" : "Create",
            accessibleLabel: album ? "Save album" : "Create album",
            disabled: disabled || !valid,
            variant: "primary",
            onPress: request(
              album
                ? { action: "edit", albumId: album.id, name: name.trim(), shuffle: model.shuffle }
                : { action: "create", name: name.trim() },
            ),
          }),
        ],
      }),
      album &&
        Stack(h, {
          children: [
            heading("Walls for " + labelFor(album)),
            Text(h, {
              tone: "muted",
              children: [
                displays.length
                  ? "Assignments include future changes and replace the current album. Confirm on each wall."
                  : "Pair a display under Manage displays to share this album.",
              ],
            }),
            ...displays.map((d) => {
              const label = d.name + " · " + d.preferences.id.slice(-6);
              const grant = library.grants.find((g) => g.linkId === d.linkId);
              const current = library.albums.find((a) => a.id === grant?.albumId);

              return Stack(h, {
                element: h.div.key(d.linkId),
                gap: "small",
                children: [
                  Text(h, {
                    children: [
                      label +
                        " — " +
                        (current && grant ? labelFor(current) + " · " + grant.state : "No album"),
                    ],
                  }),
                  Row(h, {
                    gap: "small",
                    justify: "end",
                    children: [
                      grant &&
                        Button(h, {
                          label: "Revoke",
                          accessibleLabel: `Revoke access for ${label}`,
                          variant: "danger",
                          disabled,
                          onPress: request(
                            { action: "revoke", grantId: grant.grantId },
                            "Revoke photo access for " +
                              label +
                              "? Offline copies can play for up to 15 minutes.",
                          ),
                        }),
                      Button(h, {
                        label: "Assign",
                        accessibleLabel: `Assign to ${label}`,
                        disabled,
                        onPress: request(
                          { action: "assign", albumId: album.id, linkId: d.linkId },
                          "Show " +
                            labelFor(album) +
                            " on " +
                            label +
                            " after local approval? This stops any previous album now. Offline copies may play for up to 15 minutes.",
                        ),
                      }),
                    ],
                  }),
                ],
              });
            }),
            heading("Upload to " + labelFor(album)),
            Text(h, {
              tone: "muted",
              children: [
                "Choose JPEGs up to 12 MiB and 24 megapixels each. We resize before uploading. Keep this page open until the batch finishes.",
              ],
            }),
            h.div
              .key(album.id)
              .onMount(ChooseFiles({}).pipe(Mount.map((files) => Message.SelectedFiles({ files }))))
              .children(Button(h, { label: "Upload photos", disabled })),
          ],
        }),
      heading("Photo library · " + library.photos.length + " of 200"),
      !album && Text(h, { tone: "muted", children: ["Create or select an album to add photos."] }),
      visible.length > 0 &&
        Grid(h, {
          element: h.div.key("gallery"),
          minColumn: "medium",
          children: visible.map((id, i) => {
            const number = start + i + 1;
            const label = "Photo " + number;
            const member = album?.photos.includes(id);

            return Stack(h, {
              element: h.div.key(id),
              gap: "small",
              children: [
                h.canvas
                  .class("album-thumbnail")
                  .attrs({ role: "img", "aria-label": label })
                  .onMount(ShowThumbnail({ id }).pipe(Mount.map(() => Message.FailedThumbnail()))),
                Text(h, { strong: true, children: [label] }),
                album &&
                  Button(h, {
                    label: member ? "Remove from album" : "Add to album",
                    accessibleLabel: member
                      ? `Remove from album · ${label}`
                      : `Add to album · ${label}`,
                    disabled,
                    pending:
                      model.updatingPhoto !== null && Redacted.value(model.updatingPhoto) === id,
                    onPress: request({
                      action: member ? "remove" : "add",
                      albumId: album.id,
                      photoId: id,
                    }),
                  }),
                Button(h, {
                  label: "Delete photo",
                  accessibleLabel: `Delete photo · ${label}`,
                  variant: "danger",
                  disabled,
                  onPress: request(
                    { action: "deletePhoto", photoId: id },
                    "Delete " +
                      label +
                      " from this library and every album? This cannot be undone.",
                  ),
                }),
              ],
            });
          }),
        }),
      library.photos.length > groupSize &&
        Row(h, {
          element: h.div.key("paging"),
          justify: "end",
          children: [
            start > 0 &&
              Button(h, {
                iconOnly: true,
                icon: chevronLeft,
                label: "Previous photos",
                disabled,
                onPress: Message.ChangedPage({ page: model.page - 1 }),
              }),
            start + visible.length < library.photos.length &&
              Button(h, {
                iconOnly: true,
                icon: chevronRight,
                label: "More photos",
                disabled,
                onPress: Message.ChangedPage({ page: model.page + 1 }),
              }),
          ],
        }),
    ],
  });
}
