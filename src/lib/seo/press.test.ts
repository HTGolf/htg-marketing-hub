import { describe, expect, it } from "vitest";
import {
  QUOTE_PLACEHOLDER,
  buildBoilerplate,
  clip,
  effectiveDofollow,
  findLinkToSite,
  normalizePressDraft,
  parseBacklinkBulk,
  pressPlainText,
  pressTotals,
  replaceInventedQuotes,
  reviewFlags,
  stripMarkdown,
  type BacklinkRow,
} from "./press";

const ORIGIN = "https://shop.example.com";

describe("press draft clean-up", () => {
  it("turns invented quotes into the placeholder but keeps short quoted terms", () => {
    const t = replaceInventedQuotes(`He said "this is the best wedge I have ever made" and called it the "tour grind". “Another long made up quote here”. "[QUOTE FROM HARRY TAYLOR]"`);
    expect(t).toBe(`He said ${QUOTE_PLACEHOLDER} and called it the "tour grind". ${QUOTE_PLACEHOLDER}. "[QUOTE FROM HARRY TAYLOR]"`);
  });

  it("strips markdown and clips the headline at a word", () => {
    expect(stripMarkdown("## Title\n**Bold** and _soft_ and [a link](https://x.example.com)")).toBe("Title\nBold and soft and a link");
    expect(clip("one two three four", 9)).toBe("one two");
    const out = normalizePressDraft(
      {
        headline: `**${"Harry Taylor Golf launches a new premium wedge range ".repeat(3)}**`,
        subheadline: "Sub",
        dateline: "SAN DIEGO, Calif., Dec. 1, 2026\n",
        body: "# Heading\n\nFirst para\nwraps here.\n\n\n\nSecond \"one two three four five six\" end.",
        anchors: [
          { text: "Shop wedges", url: `${ORIGIN}/collections/wedges` },
          { text: "Evil", url: "https://evil.example.net/" },
          { text: "Unknown page", url: `${ORIGIN}/pages/not-audited` },
          { text: "Dup", url: `${ORIGIN}/collections/wedges#x` },
          { text: "Home", url: "/" },
        ],
        keywords: ["Premium Wedges", "premium wedges", " junior golf sets ", "#golf", "a", "b", "c"],
      },
      { origin: ORIGIN, knownUrls: [`${ORIGIN}/`, `${ORIGIN}/collections/wedges`] },
    );
    expect(out.headline.length).toBeLessThanOrEqual(100);
    expect(out.headline).not.toMatch(/\*/);
    expect(out.dateline).toBe("SAN DIEGO, Calif., Dec. 1, 2026");
    expect(out.body).toBe(`Heading\n\nFirst para wraps here.\n\nSecond ${QUOTE_PLACEHOLDER} end.`);
    expect(out.anchors).toEqual([
      { text: "Shop wedges", url: `${ORIGIN}/collections/wedges` },
      { text: "Home", url: `${ORIGIN}/` },
    ]);
    expect(out.keywords).toEqual(["premium wedges", "junior golf sets", "golf", "a", "b"]);
  });

  it("drops every anchor when no site is configured", () => {
    const out = normalizePressDraft(
      { headline: "h", subheadline: "", dateline: "", body: "b", anchors: [{ text: "x", url: `${ORIGIN}/` }], keywords: [] },
      { origin: null, knownUrls: [] },
    );
    expect(out.anchors).toEqual([]);
  });

  it("flags numbers and superlatives for review", () => {
    expect(reviewFlags("The wedge has 4 grinds. It is made in a workshop. It is the world's best wedge.")).toEqual([
      "The wedge has 4 grinds.",
      "It is the world's best wedge.",
    ]);
  });
});

describe("boilerplate and export", () => {
  const vision = "# Brief\n\n## Brand Mission\nMake premium golf equipment easier to buy.\n\n## What Makes HTG Different\nHarry Taylor is a PGA member.\n";
  it("builds the boilerplate only from the brand vision", () => {
    expect(buildBoilerplate(vision, `${ORIGIN}/`)).toBe(
      `About Harry Taylor Golf\nHarry Taylor Golf's mission: make premium golf equipment easier to buy. Harry Taylor is a PGA member.\nLearn more at ${ORIGIN}.`,
    );
  });

  it("exports clean text with the standard end mark", () => {
    const text = pressPlainText({ headline: "H", subheadline: "S", dateline: "CITY, Dec. 1", body: "Body.\n\nMore.", boilerplate: "About", contact: "Contact" });
    expect(text).toBe("H\nS\n\nCITY, Dec. 1 – Body.\n\nMore.\n\nAbout\n\nContact\n\n###\n");
  });
});

describe("backlinks", () => {
  it("parses pasted lists (tabs or commas) and reports bad lines", () => {
    const { rows, skipped } = parseBacklinkBulk(
      "URL\tOutlet\tDate\tDofollow\nhttps://news.example.com/a\tDaily News\t2026-11-20\tyes\nhttps://b.example.org/x, B Times, nope, nofollow\nhttp://insecure.example.com/\nnot a url",
    );
    expect(rows).toEqual([
      { url: "https://news.example.com/a", outlet: "Daily News", found_on: "2026-11-20", dofollow: "yes" },
      { url: "https://b.example.org/x", outlet: "B Times", found_on: null, dofollow: "no" },
    ]);
    expect(skipped).toEqual(["http://insecure.example.com/", "not a url"]);
  });

  it("finds a link to the site and reads its rel", () => {
    const page = "https://news.example.com/story";
    expect(findLinkToSite('<a href="https://www.shop.example.com/x" rel="nofollow sponsored">HTG</a>', page, "shop.example.com")).toEqual({
      linked: true,
      rel: "nofollow sponsored",
      dofollow: false,
    });
    expect(findLinkToSite('<a href="https://shop.example.com/" rel="sponsored">a</a><a href="https://shop.example.com/b">b</a>', page, "www.shop.example.com")).toEqual({
      linked: true,
      rel: null,
      dofollow: true,
    });
    expect(findLinkToSite('<a href="https://shop.example.com.evil.net/">x</a>', page, "shop.example.com").linked).toBe(false);
  });

  it("totals live links, dofollow and spend", () => {
    const base = { press_id: "p", outlet: "", found_on: null, check_detail: null, checked_at: null, created_at: "" };
    const links: BacklinkRow[] = [
      { ...base, id: "1", url: "a", dofollow: "unknown", check_status: "live", check_rel: null },
      { ...base, id: "2", url: "b", dofollow: "yes", check_status: "live", check_rel: "nofollow" },
      { ...base, id: "3", url: "c", dofollow: "yes", check_status: "unchecked", check_rel: null },
      { ...base, id: "4", url: "d", dofollow: "yes", check_status: "gone", check_rel: null },
    ];
    expect(effectiveDofollow(links[1])).toBe("no");
    expect(pressTotals([{ cost_usd: "99.5" }, { cost_usd: null }, { cost_usd: 150 }], links)).toEqual({ links: 4, live: 2, dofollow: 2, spend: 249.5 });
  });
});
