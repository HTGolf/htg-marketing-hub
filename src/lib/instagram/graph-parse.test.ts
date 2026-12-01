import { describe, expect, it } from "vitest";
import { containerErrorMessage, instagramErrorMessage, parseContainerStatus, parseQuota, pickAccount, readInstagramConfig } from "./graph-parse";

describe("config", () => {
  it("needs the token and accepts numeric overrides only", () => {
    expect(readInstagramConfig({})).toEqual({ ok: false, reason: expect.stringMatching(/META_ACCESS_TOKEN/) });
    expect(readInstagramConfig({ META_ACCESS_TOKEN: "t", META_IG_USER_ID: "abc" }).ok).toBe(false);
    const ok = readInstagramConfig({ META_ACCESS_TOKEN: " t ", META_PAGE_ID: "123", META_API_BASE_URL: "http://127.0.0.1:9/" });
    expect(ok).toEqual({ ok: true, config: { token: "t", baseUrl: "http://127.0.0.1:9", pageId: "123", igUserId: null } });
    expect(readInstagramConfig({ META_ACCESS_TOKEN: "t" })).toMatchObject({ ok: true, config: { baseUrl: "https://graph.facebook.com" } });
  });
});

describe("discovery", () => {
  const page = (id: string, ig?: string) => ({ id, name: `Page ${id}`, ...(ig ? { instagram_business_account: { id: ig, username: `u${ig}`, profile_picture_url: "https://cdn.example/p.jpg" } } : {}) });
  it("uses the only Page with an Instagram account", () => {
    const r = pickAccount({ data: [page("1"), page("2", "17")] }, null);
    expect(r).toEqual({ ok: true, account: { igUserId: "17", username: "u17", pictureUrl: "https://cdn.example/p.jpg", pageId: "2", pageName: "Page 2" } });
  });
  it("asks for an override when several accounts are visible", () => {
    const r = pickAccount({ data: [page("1", "11"), page("2", "17")] }, null);
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/@u11, @u17.*META_IG_USER_ID/) });
    expect(pickAccount({ data: [page("1", "11"), page("2", "17")] }, "2")).toMatchObject({ ok: true, account: { igUserId: "17" } });
  });
  it("explains a missing Page or link", () => {
    expect(pickAccount({ data: [] }, null)).toMatchObject({ ok: false, reason: expect.stringMatching(/can't see any Facebook Page/) });
    expect(pickAccount({ data: [page("1")] }, null)).toMatchObject({ ok: false, reason: expect.stringMatching(/linked/) });
    expect(pickAccount({ data: [page("1")] }, "1")).toMatchObject({ ok: false, reason: expect.stringMatching(/no Instagram business account/) });
    expect(pickAccount({ data: [page("1")] }, "9")).toMatchObject({ ok: false, reason: expect.stringMatching(/can't see the Page/) });
  });
});

describe("Graph responses", () => {
  it("reads the publishing limit", () => {
    expect(parseQuota({ data: [{ quota_usage: 2, config: { quota_total: 50, quota_duration: 86400 } }] })).toEqual({ used: 2, total: 50, windowHours: 24 });
    expect(parseQuota({ data: [] })).toBeNull();
  });
  it("reads container status codes", () => {
    expect(parseContainerStatus({ status_code: "FINISHED", status: "Finished: Media container is ready" })).toEqual({ code: "FINISHED", status: "Finished: Media container is ready" });
    expect(parseContainerStatus({ status_code: "WEIRD" }).code).toBeNull();
  });
});

describe("error messages", () => {
  it("maps publishing subcodes to plain English", () => {
    expect(instagramErrorMessage(400, { code: 36003, error_subcode: 2207009 })).toMatch(/between 4:5 and 1.91:1/);
    expect(instagramErrorMessage(400, { code: 9, error_subcode: 2207042 })).toMatch(/daily publishing limit/);
    expect(instagramErrorMessage(400, { code: 9004, error_subcode: 2207052 })).toMatch(/couldn't download the image/);
    expect(instagramErrorMessage(400, { code: 190 })).toMatch(/META_ACCESS_TOKEN/);
    expect(instagramErrorMessage(403, { code: 10 })).toMatch(/instagram_content_publish/);
    expect(instagramErrorMessage(400, { code: 4 })).toMatch(/rate limiting/);
    expect(instagramErrorMessage(502, {})).toMatch(/didn't respond/);
    expect(instagramErrorMessage(400, { code: 1, error_subcode: 99 })).toBe("Instagram returned an error (400).");
  });
  it("finds the subcode in a container's error status", () => {
    expect(containerErrorMessage("Error: 2207009 aspect ratio")).toMatch(/4:5 and 1.91:1/);
    expect(containerErrorMessage(null)).toMatch(/couldn't process the image/);
  });
});

describe("inbox error messages", () => {
  it("explains the 24-hour window, turned-off message access and blocked recipients", () => {
    expect(instagramErrorMessage(400, { code: 10, error_subcode: 2534022 }, "messages")).toMatch(/outside Instagram's 24-hour reply window/);
    expect(instagramErrorMessage(400, { code: 10, error_subcode: 2018278 }, "messages")).toMatch(/24-hour/);
    expect(instagramErrorMessage(403, { code: 200, error_subcode: 2534041 }, "messages")).toMatch(/Connected tools > Allow access to messages/);
    expect(instagramErrorMessage(400, { code: 551 }, "messages")).toMatch(/isn't receiving messages/);
    expect(instagramErrorMessage(400, { code: 3 }, "messages")).toMatch(/Allow access to messages/);
  });
  it("names the right permissions for each area", () => {
    expect(instagramErrorMessage(403, { code: 10 }, "messages")).toMatch(/instagram_manage_messages.*Allow access to messages/);
    expect(instagramErrorMessage(403, { code: 200 }, "comments")).toMatch(/instagram_manage_comments/);
    expect(instagramErrorMessage(403, { code: 10 })).toMatch(/instagram_content_publish/);
    expect(instagramErrorMessage(400, { code: 100 }, "comments")).toMatch(/Refresh and try again/);
    expect(instagramErrorMessage(400, { code: 190 }, "messages")).toMatch(/META_ACCESS_TOKEN/);
  });
});
