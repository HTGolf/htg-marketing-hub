import { describe, expect, it } from "vitest";
import {
  MAX_PHOTO_BYTES,
  checkDeclaredFile,
  checkUploadedBytes,
  fitWithin,
  googleImagesUrl,
  isOwnStoragePath,
  newStoragePath,
  remainingSlots,
  selectPlannerPhotos,
  sniffImageType,
  type PhotoTag,
} from "./photos";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
const GIF = new TextEncoder().encode("GIF89a......");

describe("upload validation", () => {
  it("detects real image types by content", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(JPG)).toBe("image/jpeg");
    expect(sniffImageType(WEBP)).toBe("image/webp");
    expect(sniffImageType(SVG)).toBeNull();
    expect(sniffImageType(GIF)).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });

  it("rejects SVG and other files even when named like a photo", () => {
    expect(checkUploadedBytes(SVG)).toEqual({ ok: false, error: "That file isn't a JPG, PNG or WebP image." });
    expect(checkUploadedBytes(PNG)).toEqual({ ok: true, type: "image/png" });
    expect(checkUploadedBytes(new Uint8Array())).toMatchObject({ ok: false });
    const big = new Uint8Array(MAX_PHOTO_BYTES + 1);
    big.set(JPG);
    expect(checkUploadedBytes(big)).toMatchObject({ ok: false, error: "Photos can be up to 8 MB." });
  });

  it("checks declared type and size before uploading", () => {
    expect(checkDeclaredFile({ name: "a.jpg", type: "image/jpeg", size: 1000 }).ok).toBe(true);
    expect(checkDeclaredFile({ name: "logo.svg", type: "image/svg+xml", size: 1000 })).toMatchObject({ ok: false });
    expect(checkDeclaredFile({ name: "a.heic", type: "image/heic", size: 1000 })).toMatchObject({ ok: false });
    expect(checkDeclaredFile({ name: "big.png", type: "image/png", size: MAX_PHOTO_BYTES + 1 })).toMatchObject({
      ok: false,
      error: "big.png is over 8 MB.",
    });
    expect(checkDeclaredFile({ name: "e.png", type: "image/png", size: 0 }).ok).toBe(false);
  });

  it("counts the slots left on an item", () => {
    expect(remainingSlots(0)).toBe(12);
    expect(remainingSlots(11)).toBe(1);
    expect(remainingSlots(14)).toBe(0);
  });
});

describe("storage paths", () => {
  const item = "8b5b2b8e-1d4f-4c3a-9e1a-2f0f8c5d7a11";
  it("never uses the browser's file name", () => {
    const p = newStoragePath(item, "image/png");
    expect(p).toMatch(new RegExp(`^${item}/[0-9a-f-]{36}\\.png$`));
    expect(isOwnStoragePath(item, p)).toBe(true);
  });

  it("rejects paths for other items or with traversal", () => {
    const p = newStoragePath(item, "image/jpeg");
    expect(isOwnStoragePath("00000000-0000-4000-8000-000000000000", p)).toBe(false);
    expect(isOwnStoragePath(item, `${item}/../x.jpg`)).toBe(false);
    expect(isOwnStoragePath(item, `${item}/holiday.jpg`)).toBe(false);
    expect(isOwnStoragePath(item, `${p}.svg`)).toBe(false);
  });
});

describe("selectPlannerPhotos", () => {
  const photo = (id: string, tag: PhotoTag, created_at: string, status = "ready") => ({
    id,
    tag,
    created_at,
    status: status as "ready" | "generating" | "failed",
    storage_path: status === "ready" ? `${id}.jpg` : null,
  });

  it("takes the newest of each tag first, then the next newest", () => {
    const photos = [
      photo("a1", "Location", "2026-11-01"),
      photo("a2", "Location", "2026-11-05"),
      photo("a3", "Location", "2026-11-03"),
      photo("b1", "Product", "2026-11-04"),
      photo("c1", "Look and feel", "2026-10-01"),
      photo("c2", "Look and feel", "2026-11-02"),
    ];
    expect(selectPlannerPhotos(photos, 4).map((p) => p.id)).toEqual(["a2", "b1", "c2", "a3"]);
    expect(selectPlannerPhotos(photos).map((p) => p.id)).toEqual(["a2", "b1", "c2", "a3", "c1", "a1"]);
  });

  it("caps at six and skips photos that are not ready", () => {
    const many = Array.from({ length: 10 }, (_, i) => photo(`p${i}`, "Shot idea", `2026-11-${String(10 + i)}`));
    expect(selectPlannerPhotos(many)).toHaveLength(6);
    expect(selectPlannerPhotos([photo("g", "Product", "2026-11-01", "generating"), photo("f", "Product", "2026-11-02", "failed")])).toEqual([]);
  });
});

describe("helpers", () => {
  it("scales the long edge down to 1024 and never up", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1024, height: 768 });
    expect(fitWithin(1080, 1920)).toEqual({ width: 576, height: 1024 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("builds an encoded Google Images link", () => {
    expect(googleImagesUrl("golden hour  bunker splash")).toBe("https://www.google.com/search?tbm=isch&q=golden%20hour%20bunker%20splash");
    expect(googleImagesUrl("wedge & glove: \"close-up\"?")).toBe(
      "https://www.google.com/search?tbm=isch&q=wedge%20%26%20glove%3A%20%22close-up%22%3F",
    );
    const u = new URL(googleImagesUrl("junior golfer #1 / sizing"));
    expect(u.searchParams.get("q")).toBe("junior golfer #1 / sizing");
    expect(u.searchParams.get("tbm")).toBe("isch");
  });
});
