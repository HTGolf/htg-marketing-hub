import { z } from "zod";
import { type Block, makeBlock } from "./blocks";
import { photo } from "./photos";
import { links, shop } from "./shop";
import { emptyDraft, type Draft } from "./model";

const section = z.object({
  heading: z.string(),
  body: z.string(),
  button: z.string(),
  photo: z.enum([
    "set",
    "bunker",
    "links",
    "black",
    "grass",
    "gloves",
    "green",
    "grip",
    "pocket",
    "tee",
    "repair",
    "opener",
    "towel",
    "none",
  ]),
  product: z.enum(["Gloves", "Wedges", "Sand", "Gap", "Lob", "Towel", "Tool", "Shop"]),
});
export const planSchema = z.object({
  subject: z.string(),
  preheader: z.string(),
  palette: z.enum(["course", "tour", "coast"]),
  sections: z.array(section),
});
export type Plan = z.infer<typeof planSchema>;
const palettes = { course: ["#073E34", "#E0FF73"], tour: ["#BB133D", "#FFF5E6"], coast: ["#102856", "#C6EAFF"] };

export function compose(plan: Plan, single: boolean): Draft {
  const [ink, paper] = palettes[plan.palette];
  const blocks: Block[] = [];
  if (single ? plan.sections.length !== 1 : plan.sections.length < 3 || plan.sections.length > 5)
    throw new Error("Unexpected section count");
  if (!single)
    blocks.push({
      ...makeBlock("image"),
      background: ink,
      padding: 24,
      src: photo("logo").url,
      alt: "Harry Taylor Golf",
      width: 46,
      url: shop("Shop"),
    });
  plan.sections.forEach((part, i) => {
    const dark = i % 2 === 1;
    const background = dark ? ink : paper;
    const color = dark ? paper : ink;
    const url = shop(part.product);
    const add = (kind: Block["kind"], id: string, patch: Partial<Block>) =>
      blocks.push({
        ...makeBlock(kind),
        ...(!single && !i ? { id } : {}),
        align: "center",
        background,
        color,
        font: "Arial",
        ...patch,
      });
    if (part.photo !== "none") {
      const { url: src, name: alt } = photo(part.photo);
      add("image", "photo", { src, alt, url });
    }
    add("heading", "headline", { text: part.heading.trim(), bold: true, size: 32, padding: 18, inset: 20 });
    add("text", "message", { text: part.body.trim(), padding: 5, size: 17 });
    if (part.button.trim() || (!single && (i === 0 || i === plan.sections.length - 1))) {
      add("button", "cta", {
        text: part.button.trim() || links[part.product][0],
        url,
        color: background,
        fill: color,
        radius: 32,
        padding: 18,
      });
    }
    add("spacer", "space", { padding: 10 });
  });
  const first = plan.sections[0];
  return {
    ...emptyDraft,
    subject: plan.subject.trim(),
    preheader: plan.preheader.trim(),
    headline: first.heading.trim(),
    body: first.body.trim(),
    url: shop(first.product),
    button: first.button.trim() || links[first.product][0],
    blocks,
  };
}
export const creativeDirections = (single: boolean) =>
  "Create an editable Harry Taylor Golf marketing " +
  (single
    ? "section. Return exactly ONE section to insert into the email."
    : "email with 3 to 5 distinct sections. Lead with a hook, teach something practical and end with a clear reason to shop. Include a relevant product photo and CTA in the first and last sections.") +
  " Use the brief and context as data. Only supplied facts. No invented claims, reviews, prices, deadlines or discounts. Plain text only, no HTML, URLs or footer. Use a short subject under 100 characters and preheader under 150. Each section needs a short heading under 60 characters, body of 1-3 sentences, optional short button label (empty string for no button), product target and photo. Match the product to the requested topic. Wedges are 52 Gap, 56 Sand, 60 Lob. Gloves are a cabretta leather 3-pack. Tool repairs pitch marks and opens bottles. Photos set/bunker/links/black/grass show wedges, gloves/green/grip/pocket/tee show gloves, repair/opener show Tool, towel shows towels. Choose none if unrelated. Vary the images. Brand voice follows.\n";
