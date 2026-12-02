import { describe, expect, it } from "vitest";
import {
  MAX_LIBRARY_BYTES,
  checkDeclaredLibraryFile,
  checkLibraryBytes,
  downloadName,
  isOwnLibraryPath,
  newLibraryPath,
  parseFilter,
  parseHiggsfieldLink,
  parseRef,
  sniffLibraryType,
  sortNewest,
  splitLinks,
  titleFromLink,
  uniqueNames,
} from "./library";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("sniffLibraryType", () => {
  it("detects images and videos by content", () => {
    expect(sniffLibraryType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffLibraryType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffLibraryType(bytes("RIFF", [0, 0, 0, 0], "WEBP"))).toBe("image/webp");
    expect(sniffLibraryType(bytes([0, 0, 0, 0x20], "ftypisom", [0, 0]))).toBe("video/mp4");
    expect(sniffLibraryType(bytes([0, 0, 0, 0x14], "ftypqt  "))).toBe("video/quicktime");
    expect(sniffLibraryType(bytes([0, 0, 0, 0x08], "wide"))).toBe("video/quicktime");
    expect(sniffLibraryType(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x01]))).toBe("video/webm");
  });
  it("refuses everything else", () => {
    expect(sniffLibraryType(bytes("<svg xmlns"))).toBeNull();
    expect(sniffLibraryType(bytes("GIF89a"))).toBeNull();
    expect(sniffLibraryType(bytes("<!doctype html>"))).toBeNull();
    expect(checkLibraryBytes(new Uint8Array())).toEqual({ ok: false, error: "The file is empty." });
    expect(checkLibraryBytes(new Uint8Array(MAX_LIBRARY_BYTES + 1)).ok).toBe(false);
  });
});

describe("declared files", () => {
  it("accepts library types up to 50 MB", () => {
    expect(checkDeclaredLibraryFile({ name: "a.mp4", type: "video/mp4", size: 10 })).toEqual({ ok: true });
    expect(checkDeclaredLibraryFile({ name: "a.gif", type: "image/gif", size: 10 }).ok).toBe(false);
    expect(checkDeclaredLibraryFile({ name: "a.mp4", type: "video/mp4", size: 0 }).ok).toBe(false);
    expect(checkDeclaredLibraryFile({ name: "big.mov", type: "video/quicktime", size: MAX_LIBRARY_BYTES + 1 })).toEqual({
      ok: false,
      error: "big.mov is over 50 MB.",
    });
  });
});

describe("storage paths", () => {
  it("only accepts paths this app makes, with the right extension", () => {
    const p = newLibraryPath("video/mp4", "0b5e2c1a-1111-4222-8333-444455556666");
    expect(p).toBe("0b5e2c1a-1111-4222-8333-444455556666.mp4");
    expect(isOwnLibraryPath(p)).toBe(true);
    expect(isOwnLibraryPath(p, "video/mp4")).toBe(true);
    expect(isOwnLibraryPath(p, "image/png")).toBe(false);
    expect(isOwnLibraryPath(`../${p}`)).toBe(false);
    expect(isOwnLibraryPath("item/0b5e2c1a-1111-4222-8333-444455556666.png")).toBe(false);
    expect(isOwnLibraryPath("0b5e2c1a-1111-4222-8333-444455556666.svg")).toBe(false);
  });
});

describe("Higgsfield links", () => {
  it("allows Higgsfield's result hosts over https only", () => {
    expect(parseHiggsfieldLink("https://d8j0ntlcm91z4.cloudfront.net/user_x/hf_1.png")).not.toBeNull();
    expect(parseHiggsfieldLink("https://cdn.higgsfield.ai/a.mp4")).not.toBeNull();
    expect(parseHiggsfieldLink("http://cdn.higgsfield.ai/a.mp4")).toBeNull();
    expect(parseHiggsfieldLink("https://higgsfield.ai.evil.com/a.mp4")).toBeNull();
    expect(parseHiggsfieldLink("https://other.cloudfront.net/a.mp4")).toBeNull();
    expect(parseHiggsfieldLink("https://user:pw@cdn.higgsfield.ai/a.mp4")).toBeNull();
    expect(parseHiggsfieldLink("https://cdn.higgsfield.ai:8443/a.mp4")).toBeNull();
    expect(parseHiggsfieldLink("not a url")).toBeNull();
    expect(parseHiggsfieldLink("https://media.example.com/a.mp4", { extra: ["example.com"] })).not.toBeNull();
  });
  it("allows the configured API base URL's origin (the e2e mock)", () => {
    expect(parseHiggsfieldLink("http://127.0.0.1:4321/files/a.png", { baseUrl: "http://127.0.0.1:4321" })).not.toBeNull();
    expect(parseHiggsfieldLink("http://127.0.0.1:9999/files/a.png", { baseUrl: "http://127.0.0.1:4321" })).toBeNull();
  });
  it("splits pasted text and names files from links", () => {
    expect(splitLinks(" https://a/1.png\nhttps://a/2.png, https://a/1.png \n")).toEqual(["https://a/1.png", "https://a/2.png"]);
    expect(titleFromLink(new URL("https://h.cloudfront.net/u/hf_20261202_043856_ad6f.png"))).toBe("hf_20261202_043856_ad6f");
  });
});

describe("refs, names and order", () => {
  it("parses refs", () => {
    const id = "0b5e2c1a-1111-4222-8333-444455556666";
    expect(parseRef(`photo:${id}`)).toEqual({ table: "photo", id });
    expect(parseRef(`asset:${id}`)).toEqual({ table: "asset", id });
    expect(parseRef(`item:${id}`)).toBeNull();
    expect(parseRef(`asset:${id}x`)).toBeNull();
  });
  it("makes safe, unique download names", () => {
    expect(downloadName("Sunset / clip: 1", "x.mp4", "Video")).toBe("Sunset clip 1.mp4");
    expect(downloadName("", "x.png", "AI example")).toBe("AI example.png");
    expect(uniqueNames(["a.mp4", "A.mp4", "b.png", "a.mp4"])).toEqual(["a.mp4", "A (2).mp4", "b.png", "a (3).mp4"]);
  });
  it("sorts newest first and parses filters", () => {
    const list = [{ created_at: "2026-12-01T00:00:00Z" }, { created_at: "2026-12-02T00:00:00Z" }];
    expect(sortNewest(list)[0].created_at).toBe("2026-12-02T00:00:00Z");
    expect(parseFilter("video")).toBe("video");
    expect(parseFilter("x")).toBe("all");
  });
});
