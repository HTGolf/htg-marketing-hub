import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { campaign, catalog, categories, destination } from "./catalog";
import { applyCopy, place, template } from "./design";
import { makeBlock, imageSource } from "./blocks";
import { draftSchema, problem, renderEmail } from "./model";
import { photos } from "./photos";

it("preloads unique editable campaigns with valid copy, legal footer and real local assets", () => {
  expect(catalog.length).toBeGreaterThan(100);
  expect(new Set(catalog.map((d) => d.name)).size).toBe(catalog.length);
  for (const c of categories) expect(catalog.some((d) => d.category === c)).toBe(true);
  for (const p of photos) expect(existsSync("public" + p.url), p.url).toBe(true);
  for (const d of catalog) {
    if (d.base === "Blank") continue;
    const deal =
      d.category === "Deals"
        ? { offer: "Summer special", terms: "US only through July 4", code: "DEMO", destination: destination(d) }
        : undefined;
    const draft = campaign(d, deal);
    expect(draftSchema.safeParse(draft).success, d.name).toBe(true);
    expect(problem(draft), d.name).toBe("");
    const rendered = renderEmail(draft, "HTG address", "https://hub.test/opt-out", "Sam");
    expect(rendered.html, d.name).toContain("https://hub.test/opt-out");
    expect(rendered.html, d.name).toContain("HTG address");
    expect(rendered.html, d.name).not.toMatch(/GLOVES29|klaviyo|<script|\{\{/i);
    if (deal) {
      expect(rendered.subject, d.name).toContain(deal.offer);
      expect(rendered.text, d.name).toContain(deal.code);
      expect(rendered.text, d.name).toContain(deal.terms);
      expect(rendered.html, d.name).toContain(deal.destination);
    }
  }
});
it("preserves the product and offer when the copy changes, escapes inputs and rejects unsafe links", () => {
  const d = catalog.find((t) => t.name === "Wedge bundle")!;
  const draft = campaign(d, {
    offer: "<strong>sale</strong>",
    terms: "Today",
    code: "C",
    destination: "https://hub.test/path",
  });
  expect(renderEmail(draft, "", "", "Alex").html).toContain("&lt;strong&gt;");
  const result = applyCopy(draft, {
    subject: "Subject",
    preheader: "Preview",
    headline: "Updated",
    body: "Body",
    button: "See it",
  });
  expect(result.blocks.find((b) => b.id === "headline")?.text).toBe("Updated");
  expect(result.blocks.find((b) => b.id === "offer")?.text).toContain("sale");
  expect(result.blocks.find((b) => b.id === "cta")?.url).toBe("https://hub.test/path");
  expect(imageSource("/email-assets/../../fake.jpg")).toBe("");
  expect(problem(campaign(d, { offer: "Test", terms: "T", code: "C", destination: "javascript:bad" }))).toMatch(
    /HTTPS/,
  );
});
it("stacks two-photo rows on phones and rejects unsafe secondary destinations", () => {
  const draft = campaign(catalog.find((d) => d.style === "split")!);
  const img = draft.blocks!.find((b) => b.second)!;
  const rendered = renderEmail(draft, "", "", "Test");
  expect(rendered.html).toContain('class="pair"');
  expect(rendered.html).toContain(img.second!.src);
  expect(rendered.text).toContain(img.second!.alt);
  img.second!.url = "data:text/html,x";
  expect(problem(draft)).toBeTruthy();
  expect(renderEmail(draft, "", "", "Test").html).not.toContain("data:text");
});
it("moves and inserts at gaps without mutating a source template", () => {
  const blocks = template("Product feature").blocks!;
  const last = place(blocks, blocks[0], blocks.length);
  expect(last.at(-1)).toBe(blocks[0]);
  expect(place(last, blocks[0], 0)).toEqual(blocks);
  expect(place(blocks, blocks[0], 1)).toBe(blocks);
  expect(place(blocks, makeBlock("divider"), 1)[1].kind).toBe("divider");
});
