import { expect, it } from "vitest";
import { compose, planSchema, type Plan } from "./compose";
import { campaign } from "./catalog";
import { funnels } from "./funnels";
import { guides } from "./guides";
import { problem, renderEmail, draftSchema } from "./model";

it("keeps each interactive choice, offer and unsubscribe link in the email and the text alternative", () => {
  for (const [i, d] of funnels.entries()) {
    const draft = campaign(d, {
      offer: "Test offer",
      code: "DEMO",
      terms: "Demo only",
      destination: "https://shop.test/offer",
    });
    expect(draft.blocks!.length).toBeGreaterThan(20);
    expect(problem(draft)).toBe("");
    const { html, text } = renderEmail(draft, "Business address", "https://hub.test/unsubscribe", "Alex");
    for (const value of [
      "https://shop.test/offer",
      "Test offer",
      "DEMO",
      "Demo only",
      "https://hub.test/unsubscribe",
      ...guides[i].choices.map((_, j) => "/field-guide/" + d.guide + "?pick=" + j),
    ]) {
      expect(html).toContain(value);
      expect(text).toContain(value);
    }
    expect(html).not.toMatch(/<script|<form|<iframe/);
  }
});
it("builds editable AI rows from approved assets and links and rejects invalid output", () => {
  const section = {
    heading: "Grip check",
    body: "Hi {{first_name}}, how does the glove feel?",
    photo: "grip",
    button: "Shop gloves",
    product: "Gloves",
  } as const;
  const plan: Plan = {
    subject: "A grip check",
    preheader: "Before your next round",
    palette: "course",
    sections: [section],
  };
  expect(planSchema.safeParse({ ...plan, sections: [{ ...section, photo: "https://other.test/img" }] }).success).toBe(
    false,
  );
  expect(() => compose(plan, false)).toThrow();
  const part = compose(plan, true);
  const full = compose({ ...plan, sections: [section, section, section] }, false);
  expect(problem(full)).toBe("");
  expect(draftSchema.safeParse({ ...full, blocks: [...full.blocks!, ...part.blocks!] }).success).toBe(true);
  const { html } = renderEmail(full, "", "", "Sam");
  expect(html).toContain("Hi Sam");
  expect(html).toContain("/email-assets/grip.jpg");
  expect(html).toContain("https://harrytaylorgolf.com/products/htg-cabretta-leather-golf-glove-3-pack");
});
