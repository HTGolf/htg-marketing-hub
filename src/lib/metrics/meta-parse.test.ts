import { describe, expect, it } from "vitest";
import { resolveRange } from "./range";
import {
  adCandidates,
  adsManagerUrl,
  buildMetaDays,
  metaErrorMessage,
  minSpendFor,
  pickAction,
  rankTopAd,
  readMetaConfig,
  safeImageUrl,
  toTopAd,
} from "./meta-parse";

describe("Meta config", () => {
  it("lists missing env names and normalises the account id", () => {
    expect(readMetaConfig({})).toEqual({ ok: false, missing: ["META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID"] });
    expect(readMetaConfig({ META_ACCESS_TOKEN: "fake", META_AD_ACCOUNT_ID: "not-an-id" })).toEqual({ ok: false, missing: ["META_AD_ACCOUNT_ID"] });
    expect(readMetaConfig({ META_ACCESS_TOKEN: "fake", META_AD_ACCOUNT_ID: "act_123" })).toEqual({
      ok: true,
      token: "fake",
      accountId: "123",
      baseUrl: "https://graph.facebook.com",
    });
  });
});

describe("purchases", () => {
  it("prefers omni_purchase and never adds overlapping types", () => {
    const list = [
      { action_type: "link_click", value: "40" },
      { action_type: "purchase", value: "3" },
      { action_type: "offsite_conversion.fb_pixel_purchase", value: "3" },
      { action_type: "omni_purchase", value: "4" },
    ];
    expect(pickAction(list)).toBe(4);
    expect(pickAction(list.slice(0, 3))).toBe(3);
    expect(pickAction([{ action_type: "link_click", value: "9" }])).toBe(0);
    expect(pickAction(undefined)).toBe(0);
  });

  it("fills days Meta leaves out with zero", () => {
    const r = resolveRange("7d", "2026-11-30");
    const { current, previous } = buildMetaDays(r, [
      { date_start: "2026-11-23", spend: "50.5", inline_link_clicks: "20", actions: [{ action_type: "omni_purchase", value: "2" }], action_values: [{ action_type: "omni_purchase", value: "300" }] },
    ]);
    expect(current[0]).toEqual({ date: "2026-11-23", spend: 50.5, linkClicks: 20, purchases: 2, purchaseValue: 300 });
    expect(current[1]).toEqual({ date: "2026-11-24", spend: 0, linkClicks: 0, purchases: 0, purchaseValue: 0 });
    expect(previous).toHaveLength(7);
  });
});

describe("top ad", () => {
  const row = (id: string, spend: number, value: number, clicks = 100) => ({
    ad_id: id,
    ad_name: `Ad ${id}`,
    spend: String(spend),
    inline_link_clicks: String(clicks),
    action_values: [{ action_type: "omni_purchase", value: String(value) }],
    actions: [{ action_type: "omni_purchase", value: "1" }],
  });

  it("ranks by purchase value, then ROAS, above a minimum spend", () => {
    const ads = adCandidates([row("a", 400, 2600), row("b", 250, 2600), row("tiny", 2, 9000), row("c", 300, 600)]);
    const min = minSpendFor(2000);
    expect(min).toBe(100);
    expect(rankTopAd(ads, min)?.id).toBe("b");
  });

  it("returns null when no ad with real spend made a sale", () => {
    expect(rankTopAd(adCandidates([row("a", 400, 0), row("tiny", 2, 50)]), 10)).toBeNull();
    expect(minSpendFor(0)).toBe(10);
  });

  it("builds the card data with an Ads Manager link", () => {
    const [ad] = adCandidates([row("42", 200, 1000, 80)]);
    expect(toTopAd(ad, "123", null)).toMatchObject({ roas: 5, cpc: 2.5, managerUrl: adsManagerUrl("123", "42") });
    expect(adsManagerUrl("123", "42")).toBe("https://adsmanager.facebook.com/adsmanager/manage/ads?act=123&selected_ad_ids=42");
  });

  it("only allows http(s) preview images", () => {
    expect(safeImageUrl("https://scontent.example/x.jpg")).toBe("https://scontent.example/x.jpg");
    expect(safeImageUrl("javascript:alert(1)")).toBeNull();
    expect(safeImageUrl(undefined)).toBeNull();
  });

  it("maps Graph errors to short messages", () => {
    expect(metaErrorMessage(400, { code: 190 })).toMatch(/access token/);
    expect(metaErrorMessage(403, { code: 200 })).toMatch(/ads_read/);
    expect(metaErrorMessage(400, { code: 17 })).toMatch(/rate limiting/);
    expect(metaErrorMessage(500, null)).toMatch(/didn't respond/);
  });
});
