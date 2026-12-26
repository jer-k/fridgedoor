import { describe, expect, it } from "@effect/vitest";
import {
  allowsPrivatePhotos,
  freshPhotoCheck,
  privatePhotoChecks,
  privatePhotoRequests,
} from "../../src/display/private-photo-access.ts";
import {
  decodePhoto,
  jpegDimensions,
  storedBytes,
} from "../../src/display/private-photo-images.ts";
import { approvedCollection } from "../../src/display/private-photo-playback.ts";
import { readSlide } from "../../src/display/private-photo-store.ts";

describe("private photo playback", () => {
  const id = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";

  it("requires operator permission and browser approval for the same enabled display revision", () => {
    const capability = { id, version: 2, enabled: true, privatePhotosAllowed: true };
    expect(allowsPrivatePhotos(capability, id, 2)).toBe(true);
    expect(allowsPrivatePhotos(capability, id, 1)).toBe(false);
    expect(allowsPrivatePhotos(capability, "a different display", 2)).toBe(false);
    expect(allowsPrivatePhotos({ ...capability, enabled: false }, id, 2)).toBe(false);
    expect(allowsPrivatePhotos({ ...capability, privatePhotosAllowed: false }, id, 2)).toBe(false);
    expect(allowsPrivatePhotos(null, id, 2)).toBe(false);

    const collection = { displayId: id, approvedVersion: 2, selection: "synthetic", photos: [] };
    expect(approvedCollection(collection, id, 2)).toBe(collection);
    expect(approvedCollection(collection, "a different display", 2)).toBeNull();
    expect(approvedCollection(collection, id, 1)).toBeNull();
    expect(approvedCollection({ ...collection, approvedVersion: null }, id, 2)).toBeNull();
    expect(approvedCollection(null, id, 2)).toBeNull();
  });

  it("keeps existing approved inline collections in rotation without migration", async () => {
    const photos = [new ArrayBuffer(10), new ArrayBuffer(12)];
    const collection = { displayId: id, approvedVersion: 2, selection: "legacy", photos };
    const signal = new AbortController().signal;

    expect(approvedCollection(collection, id, 2)).toBe(collection);
    expect(await readSlide(signal, collection, 1)).toBe(photos[1]);
    expect(await readSlide(signal, collection, 2)).toBe(photos[0]);
  });

  it("invalidates old checks and decodes when replaced or torn down", () => {
    const requests = privatePhotoRequests();
    const old = requests.start();
    const next = requests.start();
    expect(old.aborted).toBe(true);
    expect(next.aborted).toBe(false);
    requests.invalidate();
    expect(next.aborted).toBe(true);
  });

  it("waits for the newest check without waiting for a superseded reply", async () => {
    const checks = privatePhotoChecks();
    const stale = Promise.withResolvers<void>();
    const newest = Promise.withResolvers<void>();
    let allowed = false;

    checks.start(async (signal) => {
      await stale.promise;

      if (!signal.aborted) allowed = true;
    });

    const authorization = checks.wait(new AbortController().signal);
    checks.start(async () => {
      await newest.promise;
      allowed = true;
    });

    newest.resolve();
    await authorization;
    expect(allowed).toBe(true);
    expect(checks.pending()).toBe(false);

    stale.resolve();
  });

  it("drops a held positive reply after revocation and stops a bounded wait on failure", async () => {
    const checks = privatePhotoChecks();
    const reply = Promise.withResolvers<void>();
    let allowed = false;

    checks.start(async (signal) => {
      await reply.promise;

      if (!signal.aborted) allowed = true;
    });

    const authorization = checks.wait(new AbortController().signal);
    checks.start(() => Promise.reject(new Error("Synthetic check failure")));
    await authorization;
    reply.resolve();
    await reply.promise;
    expect(allowed).toBe(false);

    const held = Promise.withResolvers<void>();
    checks.start(() => held.promise);
    const deadline = new AbortController();
    const waiting = checks.wait(deadline.signal);
    deadline.abort(new Error("Synthetic deadline"));
    await expect(waiting).rejects.toThrow("Synthetic deadline");
    checks.invalidate();
    held.resolve();
  });

  it("expires on either clock and rejects discontinuities before expiry", () => {
    const start = { wall: 100_000, monotonic: 1_000 };
    expect(freshPhotoCheck(start, { wall: 110_000, monotonic: 11_000 })).toBe(true);
    expect(freshPhotoCheck(start, { wall: 115_000, monotonic: 16_000 })).toBe(false);
    expect(freshPhotoCheck(start, { wall: 116_000, monotonic: 1_010 })).toBe(false);
    expect(freshPhotoCheck(start, { wall: 98_000, monotonic: 1_010 })).toBe(false);
    expect(freshPhotoCheck(start, { wall: 102_000, monotonic: 1_010 })).toBe(false);
    expect(freshPhotoCheck(start, { wall: 114_000, monotonic: 16_000 })).toBe(false);
  });

  it("reads synthetic JPEG frame dimensions and rejects truncated or non-JPEG input", () => {
    const frame = Uint8Array.of(0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 2, 0, 3, 1, 1, 0x11, 0);

    expect(jpegDimensions(frame)).toEqual({ width: 3, height: 2 });
    expect(jpegDimensions(frame.subarray(0, -1))).toBeNull();
    expect(jpegDimensions(new TextEncoder().encode("<svg/>"))).toBeNull();
  });

  it("rejects oversized input before handing it to the browser decoder", async () => {
    const signal = new AbortController().signal;
    const oversized = new Blob([new Uint8Array(storedBytes + 1)], { type: "image/jpeg" });
    const wide = Uint8Array.of(0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 1, 0x20, 1, 1, 1, 0x11, 0);

    await expect(decodePhoto(oversized, signal, true)).rejects.toThrow("Photo exceeds byte limit");
    await expect(decodePhoto(new Blob([wide]), signal, false)).rejects.toThrow(
      "Unsupported photo dimensions",
    );
  });
});
