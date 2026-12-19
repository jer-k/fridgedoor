import { describe, expect, it } from "@effect/vitest";
import {
  allowsPrivatePhotos,
  privatePhotoRequests,
} from "../../src/display/private-photo-access.ts";
import { jpegDimensions } from "../../src/display/private-photo-images.ts";
import { approvedCollection } from "../../src/display/private-photo-playback.ts";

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

  it("invalidates old checks and decodes when replaced or torn down", () => {
    const requests = privatePhotoRequests();
    const old = requests.start();
    const next = requests.start();
    expect(old.aborted).toBe(true);
    expect(next.aborted).toBe(false);
    requests.invalidate();
    expect(next.aborted).toBe(true);
  });

  it("reads synthetic JPEG frame dimensions and rejects truncated or non-JPEG input", () => {
    const frame = Uint8Array.of(0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 2, 0, 3, 1, 1, 0x11, 0);

    expect(jpegDimensions(frame)).toEqual({ width: 3, height: 2 });
    expect(jpegDimensions(frame.subarray(0, -1))).toBeNull();
    expect(jpegDimensions(new TextEncoder().encode("<svg/>"))).toBeNull();
  });
});
